// Copies the onnxruntime-web WASM runtime into public/ort so the app can load
// it from the same origin in dev, preview and production. Run automatically
// before `dev` and `build`.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const source = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const target = path.join(root, 'public', 'ort');
fs.mkdirSync(target, { recursive: true });

const files = ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
for (const file of files) {
  const from = path.join(source, file);
  const to = path.join(target, file);
  if (!fs.existsSync(from)) {
    console.error(`[sync-ort] missing ${from}. Run npm install first.`);
    process.exit(1);
  }
  const sourceSize = fs.statSync(from).size;
  const targetSize = fs.existsSync(to) ? fs.statSync(to).size : -1;
  if (sourceSize !== targetSize) {
    fs.copyFileSync(from, to);
    console.log(`[sync-ort] copied ${file} (${(sourceSize / 1_048_576).toFixed(1)} MB)`);
  }
}
