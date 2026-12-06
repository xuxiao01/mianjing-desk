import { Scope, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import ioSource from './acmIo.js?raw';
import { acmLimits, type RunOutput, type RunRequest, type RunResult } from './acmProtocol';

export function executeAcm(
  engine: QuickJSWASMModule,
  { code, stdin }: RunRequest,
  onOutput: (output: RunOutput) => void,
): RunResult {
  const deadline = performance.now() + acmLimits.executionMs;
  const encoder = new TextEncoder();
  const outputBuffer = new Uint8Array(acmLimits.outputBytes);
  let outputBytes = 0;
  let pending = '';
  let truncated = false;
  let lastFlush = -Infinity;

  function flushOutput() {
    onOutput({ type: 'output', text: pending, truncated });
    pending = '';
    lastFlush = performance.now();
  }

  function acceptOutput(text: string) {
    if (truncated || !text) return;
    const { read, written } = encoder.encodeInto(text, outputBuffer.subarray(outputBytes));
    pending += text.slice(0, read);
    outputBytes += written;
    truncated = read < text.length;
    if (truncated || pending.length >= 4096 || performance.now() - lastFlush >= 40) flushOutput();
  }

  try {
    return Scope.withScope((scope) => {
      const runtime = scope.manage(engine.newRuntime());
      runtime.setMemoryLimit(acmLimits.memoryBytes);
      runtime.setInterruptHandler(() => performance.now() >= deadline);
      const vm = scope.manage(runtime.newContext());

      scope.manage(vm.unwrapResult(vm.evalCode(ioSource, 'acm-io.js', { type: 'global' })));
      const installIo = scope.manage(vm.getProp(vm.global, 'installAcmIo'));
      // JSON keeps embedded NUL characters intact through QuickJS's C string API.
      const input = scope.manage(vm.newString(JSON.stringify(stdin)));
      const limit = scope.manage(vm.newNumber(acmLimits.outputBytes));
      const emit = scope.manage(
        vm.newFunction('writeOutput', (text) => acceptOutput(JSON.parse(vm.getString(text)))),
      );
      const finishInput = scope.manage(
        vm.unwrapResult(vm.callFunction(installIo, vm.undefined, input, emit, limit)),
      );

      const value = scope.manage(vm.unwrapResult(vm.evalCode(code, 'main.js', { type: 'global' })));
      vm.unwrapResult(runtime.executePendingJobs());
      vm.unwrapResult(vm.callFunction(finishInput, vm.undefined)).dispose();
      vm.unwrapResult(runtime.executePendingJobs());
      const promise = vm.getPromiseState(value);
      if (promise.type === 'rejected') vm.unwrapResult({ error: promise.error });
      if (promise.type === 'fulfilled' && !promise.notAPromise) promise.value.dispose();
      return { type: 'finished', status: 'success' };
    });
  } catch (error) {
    if (performance.now() >= deadline) return { type: 'finished', status: 'timeout' };
    return {
      type: 'finished',
      status: 'error',
      error:
        error instanceof Error ? [error.name, error.message].join(': ').slice(0, 2048) : '运行失败',
    };
  } finally {
    if (pending) flushOutput();
  }
}
