// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import { newQuickJSWASMModuleFromVariant, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import { acmLimits } from './acmProtocol';
import { executeAcm } from './executeAcm';

let engine: QuickJSWASMModule;
beforeAll(async () => {
  engine = await newQuickJSWASMModuleFromVariant(releaseSync);
});

function run(code: string, stdin = '') {
  let text = '';
  let truncated = false;
  const result = executeAcm(engine, { code, stdin }, (output) => {
    text += output.text;
    truncated ||= output.truncated;
  });
  return { result, text, truncated };
}

describe('ACM JavaScript 沙箱', () => {
  it.each([
    "require('fs').readFileSync(0, 'utf8')",
    "require('node:fs').readFileSync('/dev/stdin', { encoding: 'utf-8' })",
    "require('fs').readFileSync(0).toString()",
  ])('标准输入保留换行并支持 %s', (read) => {
    const result = run(
      'const [a, b] = ' + read + '.trim().split(/\\s+/).map(Number); console.log(a + b);',
      '2\n3\n',
    );
    expect(result).toEqual({
      result: { type: 'finished', status: 'success' },
      text: '5\n',
      truncated: false,
    });
  });

  it('readline 保留中文、空行和行内空格，按顺序输出并关闭一次', () => {
    const result = run(
      `require('node:readline').createInterface({ input: process.stdin, output: process.stdout })
        .on('line', (line) => console.log(JSON.stringify(line)))
        .on('close', () => process.stdout.write('完成'));`,
      '你好\r\n\r\n 世界 \n',
    );
    expect(result.text).toBe('"你好"\n""\n" 世界 "\n完成');
    expect(result.result.status).toBe('success');
  });

  it('手动关闭停止后续行，空输入仍触发 close', () => {
    const program = `
      const reader = require('readline').createInterface({input: process.stdin});
      reader.on('line', (line) => { console.log(line); reader.close(); });
      reader.on('close', () => console.log('关闭'));
    `;
    expect(run(program, '首行\n次行\n').text).toBe('首行\n关闭\n');
    expect(run(program).text).toBe('关闭\n');
  });

  it('输出保留 NUL、Unicode 和不同输出方式的顺序', () => {
    const result = run(
      "process.stdout.write(require('fs').readFileSync(0, 'utf8')); console.error(3, 4n);",
      '你好\0🌏 ',
    );
    expect(result.text).toBe('你好\0🌏 3 4n\n');
  });

  it('保留报错前的输出，显示语法和运行错误', () => {
    expect(run('const = 1').result).toMatchObject({
      status: 'error',
      error: expect.stringContaining('SyntaxError'),
    });
    const failed = run("console.log('<b>文本</b>'); throw new Error('坏输入');");
    expect(failed.text).toBe('<b>文本</b>\n');
    expect(failed.result).toMatchObject({
      status: 'error',
      error: expect.stringContaining('坏输入'),
    });
    expect(run("Promise.reject(new Error('异步错误'));").result).toMatchObject({
      status: 'error',
      error: expect.stringContaining('异步错误'),
    });
  });

  it('程序只能使用沙箱能力，下一轮从新的全局环境开始', () => {
    run('globalThis.previous = true;');
    expect(
      run(
        'console.log(typeof previous, typeof document, typeof fetch, typeof localStorage, typeof indexedDB, typeof postMessage, typeof process.env);',
      ).text,
    ).toBe('undefined undefined undefined undefined undefined undefined undefined\n');
    expect(run("require('fs').readFileSync('data.txt', 'utf8')").result).toMatchObject({
      status: 'error',
      error: expect.stringContaining('只能读取标准输入'),
    });
    expect(run("require('node:os')").result).toMatchObject({
      status: 'error',
      error: expect.stringContaining('只支持 require'),
    });
  });

  it('按 UTF-8 字节截断输出，保留完整的汉字', () => {
    const fullChars = Math.floor(acmLimits.outputBytes / 3);
    const result = run("process.stdout.write('界'.repeat(" + (fullChars + 2) + '));');
    expect(result.text).toBe('界'.repeat(fullChars));
    expect(result.truncated).toBe(true);
    expect(result.result.status).toBe('success');
  });

  it('堆上限会阻止过大的分配', () => {
    const result = run('const data = new Uint8Array(' + (acmLimits.memoryBytes + 1) + ');');
    expect(result.result).toMatchObject({ status: 'error', error: expect.any(String) });
  });

  it('无限循环被中断，保留超时前打印的内容', () => {
    const result = run("console.log('开始'); while (true) {}");
    expect(result.result.status).toBe('timeout');
    expect(result.text).toBe('开始\n');
  }, 7000);
});
