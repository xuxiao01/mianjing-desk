// This script is loaded as text and evaluated only in the QuickJS context.
globalThis.installAcmIo = function (stdinJSON, writeOutput, outputLimit) {
  delete globalThis.installAcmIo;
  let input = JSON.parse(stdinJSON);
  const packOutput = JSON.stringify;
  const slice = Function.call.bind(String.prototype.slice);
  const readers = new Set();
  const stdin = {};

  function takeInput() {
    const text = input;
    input = '';
    return text;
  }

  function checkEncoding(encoding) {
    if (encoding == null) return;
    if (typeof encoding !== 'string' || !/^utf-?8$/i.test(encoding)) {
      throw new TypeError('标准输入和输出只支持 UTF-8 编码');
    }
  }

  function write(text) {
    // Bound the text crossing the VM boundary before the host counts UTF-8 bytes.
    writeOutput(packOutput(slice(text, 0, outputLimit + 1)));
  }

  const stdout = {
    write(text, encoding) {
      if (typeof text !== 'string') throw new TypeError('process.stdout.write 需要字符串');
      checkEncoding(encoding);
      write(text);
      return true;
    },
  };

  const fs = {
    readFileSync(path, options) {
      if (path !== 0 && path !== '/dev/stdin') {
        throw new Error('readFileSync 只能读取标准输入，请使用 0 或 /dev/stdin');
      }
      const encoding = options && typeof options === 'object' ? options.encoding : options;
      checkEncoding(encoding);
      const text = takeInput();
      if (encoding != null) return text;
      return {
        toString(outputEncoding) {
          checkEncoding(outputEncoding);
          return text;
        },
      };
    },
  };

  const readline = {
    createInterface(options) {
      if (options?.input !== stdin) throw new Error('readline 的 input 需要使用 process.stdin');
      const handlers = { line: [], close: [] };
      let closed = false;
      const reader = {
        on(event, listener) {
          if (event !== 'line' && event !== 'close') {
            throw new Error('readline 只支持 line 和 close 事件');
          }
          if (typeof listener !== 'function') throw new TypeError('监听器需要是函数');
          handlers[event].push(listener);
          return reader;
        },
        close() {
          if (closed) return;
          closed = true;
          readers.delete(deliver);
          for (const listener of handlers.close.slice()) listener.call(reader);
        },
      };
      function deliver() {
        const text = takeInput();
        if (text) {
          const lines = text.split(/\r\n|\n|\r/);
          if (lines.at(-1) === '') lines.pop();
          for (const line of lines) {
            if (closed) break;
            for (const listener of handlers.line.slice()) listener.call(reader, line);
          }
        }
        reader.close();
      }
      readers.add(deliver);
      return reader;
    },
  };

  function format(value) {
    if (typeof value === 'bigint') return String(value) + 'n';
    if (typeof value !== 'object' || value === null) return String(value);
    try {
      return packOutput(value) ?? String(value);
    } catch {
      return String(value);
    }
  }

  function log(...values) {
    write(values.map(format).join(' ') + '\n');
  }

  globalThis.console = { log, error: log };
  globalThis.process = { stdin, stdout };
  globalThis.require = (moduleName) => {
    switch (moduleName) {
      case 'fs':
      case 'node:fs':
        return fs;
      case 'readline':
      case 'node:readline':
        return readline;
      default:
        throw new Error('练习台只支持 require("fs") 和 require("readline")');
    }
  };

  return () => {
    for (const deliver of readers) deliver();
  };
};
