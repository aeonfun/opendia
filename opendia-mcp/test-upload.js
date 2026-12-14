// Upload tests: element_upload_file reads files only from --upload-dir.
//
// A fake extension records what the server forwards, so each case can check
// both the MCP result and whether any file bytes left the server at all.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const WebSocket = require('ws');
const { SERVER, sleep, makeAsserter, startServer } = require('./test-helpers');

const { assert, state } = makeAsserter();

const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('OPENDIA_'))
);

async function withServerAndExtension(args, fn) {
  const srv = await startServer({ args: ['--ws-port=27571', '--http-port=27572', ...args], env: baseEnv });
  const frames = [];
  let buf = '';
  srv.proc.stdout.on('data', (c) => {
    buf += c.toString();
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const l of lines) {
      try { frames.push(JSON.parse(l)); } catch { /* non-JSON */ }
    }
  });

  const forwarded = [];
  const ws = new WebSocket(`ws://127.0.0.1:${srv.wsPort}`);
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  ws.on('message', (data) => {
    const msg = JSON.parse(data);
    if (!msg.id) return;
    forwarded.push(msg);
    ws.send(JSON.stringify({ id: msg.id, result: { success: true } }));
  });
  ws.send(JSON.stringify({ type: 'register', tools: [{ name: 'element_upload_file', description: 'x', inputSchema: { type: 'object' } }] }));
  await sleep(400);

  let nextId = 1;
  const call = async (args) => {
    const id = nextId++;
    srv.proc.stdin.write(JSON.stringify({
      jsonrpc: '2.0', id, method: 'tools/call',
      params: { name: 'element_upload_file', arguments: args },
    }) + '\n');
    await sleep(400);
    return frames.find((f) => f.id === id)?.result;
  };

  try {
    await fn({ call, forwarded });
  } finally {
    ws.close();
    srv.proc.kill();
    await sleep(200);
  }
}

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opendia-upload-'));
  const uploads = path.join(root, 'uploads');
  fs.mkdirSync(path.join(uploads, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(uploads, 'photo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
  fs.writeFileSync(path.join(uploads, 'sub', 'notes.txt'), 'hello');
  fs.writeFileSync(path.join(root, 'secret.txt'), 'outside');

  try {
    // --- Off by default ---
    await withServerAndExtension([], async ({ call, forwarded }) => {
      const result = await call({ element_id: 'element_1', file_path: 'photo.png' });
      assert('without --upload-dir the call fails', result?.isError === true);
      assert('the error says how to turn uploads on',
        result?.content?.[0]?.text.includes('--upload-dir'), result?.content?.[0]?.text);
      assert('nothing is forwarded to the extension', forwarded.length === 0);
    });

    await withServerAndExtension([`--upload-dir=${uploads}`], async ({ call, forwarded }) => {
      // --- A file in the folder is sent as name, type and base64 bytes ---
      const ok = await call({ element_id: 'element_1', file_path: 'photo.png', tab_id: 7 });
      assert('a file inside the folder uploads', ok?.isError === false, ok?.content?.[0]?.text);
      const params = forwarded[0]?.params;
      assert('the extension gets the file contents', params?.file?.data ===
        fs.readFileSync(path.join(uploads, 'photo.png')).toString('base64'));
      assert('the file name and type are set',
        params?.file?.name === 'photo.png' && params?.file?.type === 'image/png', JSON.stringify(params?.file?.name));
      assert('file_path is not forwarded', !('file_path' in (params || {})));
      assert('other arguments pass through', params?.element_id === 'element_1' && params?.tab_id === 7);

      const nested = await call({ element_id: 'element_1', file_path: 'sub/notes.txt' });
      assert('a file in a subfolder uploads', nested?.isError === false, nested?.content?.[0]?.text);

      // --- Nothing outside the folder ---
      const before = forwarded.length;
      for (const filePath of ['../secret.txt', path.join(root, 'secret.txt'), 'sub/../../secret.txt']) {
        const result = await call({ element_id: 'element_1', file_path: filePath });
        assert(`${filePath} is refused`, result?.isError === true &&
          result.content[0].text.includes('outside the upload folder'), result?.content?.[0]?.text);
      }
      const missing = await call({ element_id: 'element_1', file_path: 'nope.png' });
      assert('a missing file is refused', missing?.isError === true &&
        missing.content[0].text.includes('File not found'), missing?.content?.[0]?.text);
      const folder = await call({ element_id: 'element_1', file_path: 'sub' });
      assert('a folder is refused', folder?.isError === true &&
        folder.content[0].text.includes('is not a file'), folder?.content?.[0]?.text);
      assert('refused calls forward nothing', forwarded.length === before);
    });

    // --- A bad --upload-dir is a usage error ---
    const res = spawnSync(process.execPath, [SERVER, `--upload-dir=${path.join(root, 'missing')}`], {
      env: baseEnv, input: '', encoding: 'utf8', timeout: 10000,
    });
    assert('a missing --upload-dir exits non-zero', res.status === 1, `status=${res.status}`);
    assert('and says so', res.stderr.includes('does not exist'), res.stderr.trim().split('\n')[0]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run()
  .then(() => {
    console.log(state.failures === 0 ? '\n✅ Upload tests passed' : `\n❌ ${state.failures} failure(s)`);
    process.exit(state.failures === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error('❌ Harness error:', e.message);
    process.exit(1);
  });
