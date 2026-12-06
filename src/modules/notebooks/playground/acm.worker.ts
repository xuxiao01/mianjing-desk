/// <reference lib="webworker" />
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import wasmLocation from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import type { RunEvent, RunRequest } from './acmProtocol';
import { executeAcm } from './executeAcm';

declare const self: DedicatedWorkerGlobalScope;
const send = (event: RunEvent) => self.postMessage(event);

self.addEventListener(
  'message',
  async ({ data }: MessageEvent<RunRequest>) => {
    try {
      const engine = await newQuickJSWASMModuleFromVariant(
        newVariant(releaseSync, { wasmLocation }),
      );
      send({ type: 'started' });
      send(executeAcm(engine, data, send));
    } catch {
      send({ type: 'finished', status: 'error', error: '运行环境加载失败，请重试' });
    }
  },
  { once: true },
);
