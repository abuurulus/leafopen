import { chromium } from '@playwright/test';
import path from 'node:path';

const file = path.join(process.cwd(), 'artifacts', 'fake-camera.y4m');
for (const [label, args] of [
  ['fake-device-only', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required']],
  ['fake-file', ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file, '--autoplay-policy=no-user-gesture-required']],
]) {
  const browser = await chromium.launch({ args });
  const context = await browser.newContext({ permissions: ['camera'] });
  const page = await context.newPage();
  await page.goto('http://localhost:5173/');
  const result = await page.evaluate(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.srcObject = stream;
      document.body.appendChild(video);
      await video.play().catch((e) => console.log('play error', e.message));
      await new Promise((r) => setTimeout(r, 1500));
      const track = stream.getVideoTracks()[0];
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        paused: video.paused,
        label: track.label,
        settings: track.getSettings(),
      };
    } catch (error) {
      return { error: String(error) };
    }
  });
  console.log(label, result);
  await browser.close();
}
