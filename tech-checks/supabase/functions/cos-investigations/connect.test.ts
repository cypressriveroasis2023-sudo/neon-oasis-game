// All sockets are local fakes. Run without --allow-net.
import { pullClip, ReplayConnectTimeout } from '../cos-camera-desk/clip.ts';

function check(value: unknown, message: string): asserts value {
  if (!value) throw Error(message);
}
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const playback = (ms?: number) =>
  pullClip('192.0.2.7', 1454, '/media/record1', 1_730_000_000, 5, 'test', 'test', true, 22000, false, ms);

async function fakeConnect(
  connect: (options: Deno.ConnectOptions) => Promise<Deno.TcpConn>,
  test: () => Promise<void>,
) {
  const original = Deno.connect;
  try {
    Deno.connect = connect as typeof Deno.connect;
    await test();
  } finally {
    Deno.connect = original;
  }
}

Deno.test('bounded replay times out, aborts the dial and closes an ignored late socket without writing', async () => {
  let signal: AbortSignal | undefined;
  let writes = 0, closes = 0;
  let finish!: (socket: Deno.TcpConn) => void;
  const pending = new Promise<Deno.TcpConn>((resolve) => finish = resolve);
  await fakeConnect((options) => {
    signal = options.signal;
    return pending;
  }, async () => {
    const result = await playback(5).catch((e) => e);
    check(result instanceof ReplayConnectTimeout && signal?.aborted, 'dial did not time out cleanly');
    finish({
      close() {
        closes++;
      },
      write() {
        writes++;
      },
    } as unknown as Deno.TcpConn);
    await pending;
    check(closes === 1 && !writes, 'late connection was leaked or used');
  });
});

Deno.test('a runtime that rejects on abort also reports the bounded connection timeout', async () => {
  await fakeConnect(({ signal }) =>
    new Promise((_, reject) => {
      signal!.addEventListener('abort', () => reject(Error('native error')), { once: true });
    }), async () => {
    check(await playback(5).catch((e) => e) instanceof ReplayConnectTimeout, 'native error surfaced');
  });
});

Deno.test('the connection timer is cleared on success and never interrupts a slow first response', async () => {
  let signal: AbortSignal | undefined;
  let closed = false;
  await fakeConnect(async (options) => {
    signal = options.signal;
    return {
      async write(data: Uint8Array) {
        return data.length;
      },
      async read() {
        await wait(20);
        return null;
      },
      close() {
        closed = true;
      },
    } as unknown as Deno.TcpConn;
  }, async () => {
    const result = await playback(5);
    check(signal && !signal.aborted && closed, 'connected socket aborted or leaked');
    check(result.stopReason === 'camera closed the stream', 'stream handling changed');
  });
});

Deno.test('refusal clears the timer and ordinary Camera Desk calls do not opt into a deadline', async () => {
  const refused = Error('connection refused');
  const signals: (AbortSignal | undefined)[] = [];
  await fakeConnect(async (options) => {
    signals.push(options.signal);
    throw refused;
  }, async () => {
    check(await playback(5).catch((e) => e) === refused, 'immediate refusal was masked');
    check(await playback().catch((e) => e) === refused, 'Camera Desk refusal changed');
    await wait(20);
    check(
      signals.length === 2 && signals[0] && !signals[0].aborted && !signals[1],
      'unexpected timeout or retries',
    );
  });
});

for (const hevc of [false, true]) {
  Deno.test(
    'fragmented ' + (hevc ? 'H.265' : 'H.264') + ' preserves all bytes across buffer compactions',
    async () => {
      const text = new TextEncoder();
      const sdp = 'm=video 0 RTP/AVP 96\r\na=rtpmap:96 ' + (hevc ? 'H265' : 'H264') + '/90000\r\n';
      const ok = 'RTSP/1.0 200 OK\r\n';
      const headers = text.encode(
        ok + 'Content-Length: ' + sdp.length + '\r\n\r\n' + sdp + ok + 'Session: test\r\n\r\n' + ok + '\r\n',
      );
      // Each keyframe is split into three RTP packets. TCP splits those packets
      // again, including inside their headers. The total exceeds two buffers.
      const part = 32000, count = 7, header = hevc ? 3 : 2;
      const step = 16 + header + part;
      const wire = new Uint8Array(headers.length + count * 3 * step);
      wire.set(headers);
      const expected: Uint8Array[] = [];
      for (let i = 0; i < count; i++) {
        const nal = Uint8Array.from({ length: part * 3 + header - 1 }, (_, p) => (i * 41 + p) & 255);
        nal.set(hevc ? [0x26, 1] : [0x65]);
        expected.push(nal);
        for (let j = 0; j < 3; j++) {
          const seq = i * 3 + j, pos = headers.length + seq * step;
          wire.set([0x24, 0, 0, 0, 0x80, 96], pos);
          const view = new DataView(wire.buffer, pos);
          view.setUint16(2, step - 4);
          view.setUint16(6, seq);
          view.setUint32(8, 90000 + 3600 * i);
          const flags = j === 0 ? 0x80 : j === 2 ? 0x40 : 0;
          wire.set(hevc ? [0x62, 1, flags | 19] : [0x7c, flags | 5], pos + 16);
          const start = j * part + header - 1;
          wire.set(nal.subarray(start, start + part), pos + 16 + header);
        }
      }
      const chunks = [1, 2, 3, 1460, 845, 21939, 65230];
      await fakeConnect(async () => {
        let pos = 0, read = 0;
        return {
          async write(data: Uint8Array) {
            return data.length;
          },
          async read(dst: Uint8Array) {
            if (pos === wire.length) return null;
            const n = Math.min(dst.length, wire.length - pos, chunks[read++ % chunks.length]);
            if (!n) throw Error('empty read buffer');
            dst.set(wire.subarray(pos, pos + n));
            pos += n;
            return n;
          },
          close() {},
        } as unknown as Deno.TcpConn;
      }, async () => {
        for (const ms of [undefined, 8000]) {
          const result = await playback(ms);
          check(result.hevc === hevc && result.aus.length === count, 'wrong codec or frame count');
          result.aus.forEach(({ ts, key, nals }, i) => {
            check(key && ts === 90000 + 3600 * i && nals.length === 1, 'frame timing or boundary changed');
            check(
              nals[0].length === expected[i].length && nals[0].every((b, p) => b === expected[i][p]),
              'frame bytes changed',
            );
          });
        }
      });
    },
  );
}

Deno.test('investigation stops an unrecognized response at the receive buffer limit', async () => {
  let bytes = 0, closed = false;
  await fakeConnect(async () =>
    ({
      async write(data: Uint8Array) {
        return data.length;
      },
      async read(dst: Uint8Array) {
        if (bytes >= 262144) throw Error('additional read past limit');
        const n = Math.min(4096, dst.length);
        dst.fill(65, 0, n);
        bytes += n;
        return n;
      },
      close() {
        closed = true;
      },
    }) as unknown as Deno.TcpConn, async () => {
    const result = await playback(8000);
    check(result.stopReason === 'oversized replay response' && bytes === 262144 && closed, 'unbounded read');
    check(!result.aus.length, 'invalid response became a video');
  });
});
