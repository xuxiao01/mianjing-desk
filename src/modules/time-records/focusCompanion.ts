import { computed, onMounted, onUnmounted, shallowRef, watch } from 'vue';
import { personalScope } from '@/modules/personal/access';
import { minuteMs } from './focusModel';
import { focusClockControl } from './useFocusTimer';

const endpoint = 'http://127.0.0.1:53147/v1';
const storageKey = 'mianjing.focus-companion.v1';
const sites = new Map([
  ['https://xuxiaoapi.online', 'production'],
  ['http://127.0.0.1:5175', 'local'],
]);
type Action = 'start' | 'pause' | 'resume' | 'show';
type Phase = 'idle' | 'running' | 'paused' | 'review';
type Command = {
  id: string;
  action: Action;
  revision: number;
  expiresAt: number;
};
type StartControl = {
  label: string;
  allowed: boolean;
  start: () => void;
};
type Binding = { scope: string; token: string };
type Live = Binding & { client: string; controller: AbortController };

const available = /Macintosh/.test(navigator.userAgent) && sites.has(location.origin);
const status = shallowRef<'off' | 'pairing' | 'connecting' | 'connected' | 'error'>('off');
const startControl = shallowRef<StartControl>();

export const focusCompanionUI = { available, status, connect, disconnect };

export function exposeFocusStart(control?: StartControl) {
  startControl.value = control;
}

const snapshot = computed(() => {
  const { mode, minutes, round, pending } = focusClockControl.session.value;
  const phase: Phase = pending
    ? 'review'
    : round
      ? round.runningSince === null
        ? 'paused'
        : 'running'
      : 'idle';
  const tasks = focusClockControl.roundTasks.value;
  const parent = focusClockControl.roundParent.value?.title;
  const task =
    parent && tasks.length > 1
      ? `${parent} · ${tasks.length} 项`
      : [parent, ...tasks.map(({ title }) => title)].filter(Boolean).join(' / ');
  return {
    phase,
    mode,
    targetMs: minutes * minuteMs,
    elapsedMs: round?.elapsedMs ?? 0,
    runningSince: round?.runningSince ?? null,
    label: (phase === 'idle' ? startControl.value?.label : task || '自由专注')?.slice(0, 160),
    canStart: phase === 'idle' && !!startControl.value?.allowed,
  };
});

let live: Live | undefined;
let pairing: AbortController | undefined;
let revision = 0;
let openTimeRecords: (() => void) | undefined;

function readBinding(): Binding | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    return value?.scope === String(personalScope.value) && typeof value.token === 'string'
      ? value
      : null;
  } catch {
    return null;
  }
}

function remember(binding?: Binding) {
  try {
    if (binding) sessionStorage.setItem(storageKey, JSON.stringify(binding));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // The active connection can still work without session storage.
  }
}

function request(
  route: string,
  body: object,
  options: { token?: string; signal?: AbortSignal; keepalive?: boolean } = {},
) {
  const { token, signal, keepalive } = options;
  return fetch(endpoint + route, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(body),
    signal,
    keepalive,
    mode: 'cors',
    credentials: 'omit',
    redirect: 'error',
    targetAddressSpace: 'loopback',
  } as RequestInit);
}

function leave(forget: boolean) {
  pairing?.abort();
  pairing = undefined;
  const connection = live;
  live = undefined;
  status.value = 'off';
  if (forget) remember();
  if (!connection) return;
  connection.controller.abort();
  void request(
    forget ? '/disconnect' : '/leave',
    { client: connection.client },
    { token: connection.token, keepalive: true },
  ).catch(() => undefined);
}

function disconnect() {
  leave(true);
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(settle, ms);
    function settle() {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', settle);
      resolve();
    }
    signal.addEventListener('abort', settle, { once: true });
  });
}

function connect() {
  if (!available || personalScope.value === null || live || pairing) return;
  const site = sites.get(location.origin);
  const scope = String(personalScope.value);
  const nonce = crypto.randomUUID();
  const controller = new AbortController();
  pairing = controller;
  status.value = 'pairing';
  window.location.href = `mianjing-launcher://timer/connect?site=${site}&nonce=${nonce}`;
  void pair();

  async function pair() {
    const deadline = Date.now() + 60_000;
    try {
      while (pairing === controller && Date.now() < deadline) {
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
          const response = await request('/pair', { nonce }, { signal });
          if (pairing !== controller) return;
          if (response.ok && response.status === 200) {
            const { token } = await response.json();
            if (pairing !== controller) return;
            if (typeof token !== 'string' || !/^[\da-f-]{36}$/i.test(token)) break;
            remember({ scope, token });
            follow({ token, scope });
            return;
          }
          if (response.status === 409) break;
        } catch {
          if (controller.signal.aborted) return;
        }
        await delay(800, controller.signal);
      }
      if (pairing === controller) status.value = 'error';
    } finally {
      controller.abort();
      if (pairing === controller) pairing = undefined;
    }
  }
}

export function acceptsFocusCommand(
  state: { phase: Phase; canStart: boolean },
  currentRevision: number,
  command: Command,
  now = Date.now(),
) {
  if (now >= command.expiresAt) return false;
  if (command.action === 'show') return true;
  if (command.revision !== currentRevision) return false;
  switch (command.action) {
    case 'start':
      return state.phase === 'idle' && state.canStart;
    case 'pause':
      return state.phase === 'running';
    case 'resume':
      return state.phase === 'paused';
    default:
      return false;
  }
}

function send(connection: Live, route: string, commandId?: string) {
  return request(
    route,
    { client: connection.client, state: snapshot.value, revision, commandId },
    {
      token: connection.token,
      signal: AbortSignal.any([connection.controller.signal, AbortSignal.timeout(12_000)]),
    },
  );
}

function follow(binding: Binding) {
  if (live) return;
  const connection = {
    ...binding,
    client: crypto.randomUUID(),
    controller: new AbortController(),
  };
  live = connection;
  status.value = 'connecting';
  void poll();

  async function poll() {
    const { signal } = connection.controller;
    let lastCommand: string | undefined;
    let failures = 0;
    const reconnectUntil = Date.now() + 17_000;
    while (live === connection) {
      try {
        const response = await send(connection, '/sync');
        if (live !== connection || connection.scope !== String(personalScope.value)) return;
        if (response.status === 401) {
          disconnect();
          return;
        }
        if (response.status === 409) {
          if (Date.now() >= reconnectUntil) break;
          await delay(800, signal);
          continue;
        }
        if (!response.ok) throw new Error();
        const { command } = (await response.json()) as { command?: Command };
        if (live !== connection || connection.scope !== String(personalScope.value)) return;
        status.value = 'connected';
        failures = 0;
        if (!command) continue;
        if (command.id !== lastCommand) {
          lastCommand = command.id;
          if (acceptsFocusCommand(snapshot.value, revision, command)) {
            if (command.action === 'start') startControl.value?.start();
            else if (command.action === 'show') openTimeRecords?.();
            else focusClockControl.toggle();
          }
        }
        // The observed browser state, including rejected commands, is acknowledged together.
        void send(connection, '/update', command.id).catch(() => undefined);
      } catch {
        if (signal.aborted) return;
        failures += 1;
        status.value = 'connecting';
        if (failures >= 3) break;
        await delay(500, signal);
      }
    }
    if (live === connection) {
      live = undefined;
      remember();
      status.value = 'error';
    }
  }
}

export function useFocusCompanion(open: () => void) {
  if (!available) return;
  openTimeRecords = open;
  function restore() {
    const binding = readBinding();
    if (binding && personalScope.value !== null) follow(binding);
  }
  function pageHidden() {
    leave(false);
  }
  watch(
    snapshot,
    () => {
      revision += 1;
      if (live?.scope === String(personalScope.value))
        void send(live, '/update').catch(() => undefined);
    },
    { flush: 'sync' },
  );
  watch(personalScope, (_scope, previous) => {
    if (previous !== null) disconnect();
    restore();
  });
  onMounted(() => {
    restore();
    window.addEventListener('pagehide', pageHidden);
    window.addEventListener('pageshow', restore);
  });
  onUnmounted(() => {
    pageHidden();
    window.removeEventListener('pagehide', pageHidden);
    window.removeEventListener('pageshow', restore);
  });
}
