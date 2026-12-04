// Chụp ảnh Google Play (store/<app>/screenshots*, 1080×1920) và ảnh trang giới thiệu (landing/shots, 360×640 webp)
// từ dev server của từng app (.claude/launch.json; công cụ xem thử chạy tối đa 5 server một lúc → chụp làm hai đợt).
//   npm i --no-save puppeteer-core@24      (một lần; dùng Chrome đã cài trong máy)
//   node scripts/store-shots.mjs . harmonica,recorder,kalimba,guitar,pianica vi,en
//   node scripts/store-shots.mjs . tranh,organ vi,en
// Mỗi app một hồ sơ trình duyệt mới (như máy vừa cài). Micro giả là một bộ dao động: Dò nốt nghe một nốt chuẩn,
// Theo dõi nghe 17 nốt đầu bài Amazing Grace. Dòng in ra cho biết thanh Theo dõi đã tới 17/32 chưa và lỗi trang nếu có.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const [repo, appArg, langArg = 'vi,en'] = process.argv.slice(2);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const APPS = {
  harmonica: { port: 5173, song: 'sample-amazing-grace', practice: '/tap-cao-do?mode=bend', hz: 523.25, land: 'harmonica' },
  recorder: { port: 5174, song: 'sample-amazing-grace-recorder', practice: '/tap-cao-do?mode=hold', hz: 440, land: 'sao' },
  kalimba: { port: 5175, song: 'sample-amazing-grace-kalimba', practice: '/jam', hz: 523.25, land: 'kalimba' },
  guitar: { port: 5176, song: 'sample-amazing-grace-guitar', practice: '/tap-hop-am', hz: 110, land: 'guitar' },
  pianica: { port: 5177, song: 'sample-amazing-grace-pianica', practice: '/nghe-dap', hz: 440, land: 'pianica' },
  tranh: { port: 5178, song: 'sample-amazing-grace-tranh', practice: '/tap-boi-am', hz: 392, land: 'tranh' },
  organ: { port: 5179, song: 'sample-amazing-grace-organ', practice: '/tap-nhip', hz: 261.63, land: 'organ' },
};
const NAMES = {
  vi: ['1-thu-vien', '2-bai-hat', '3-hoc', '4-luyen-tap', '5-do-not', '6-theo-doi'],
  en: ['1-library', '2-song', '3-learn', '4-practice', '5-tuner', '6-follow'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// micro giả: một bộ dao động; window.__tone(hz) bật nốt, __tone(0) tắt
const FAKE_MIC = () => {
  let fake = null;
  const make = () => {
    if (fake) return fake;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const h2 = ctx.createOscillator();
    const g = ctx.createGain();
    const g2 = ctx.createGain();
    g.gain.value = 0; g2.gain.value = 0.35;
    osc.connect(g); h2.connect(g2); g2.connect(g);
    osc.start(); h2.start();
    fake = { ctx, osc, h2, g };
    return fake;
  };
  // mỗi lần xin micro một luồng mới (trang trước tắt micro thì luồng cũ đã dừng)
  navigator.mediaDevices.getUserMedia = async () => { const f = make(); const dest = f.ctx.createMediaStreamDestination(); f.g.connect(dest); return dest.stream; };
  window.__tone = (hz) => {
    const f = make();
    const t = f.ctx.currentTime;
    if (hz) { f.osc.frequency.setValueAtTime(hz, t); f.h2.frequency.setValueAtTime(hz * 2, t); }
    f.g.gain.setTargetAtTime(hz ? 0.4 : 0, t, 0.008);
  };
};

async function shoot(browser, app, lang) {
  const cfg = APPS[app];
  const base = `http://localhost:${cfg.port}/`;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.emulate({ viewport: { width: 360, height: 640, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.evaluateOnNewDocument((l) => { localStorage.setItem('sotab-lang', l); }, lang);
  await page.evaluateOnNewDocument(FAKE_MIC);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const outDir = path.join(repo, 'store', app, lang === 'vi' ? 'screenshots' : 'screenshots-en');
  const shots = [];
  const snap = async (i) => {
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await sleep(450);
    const file = path.join(outDir, `${NAMES[lang][i]}.png`);
    await page.screenshot({ path: file });
    shots[i] = file;
  };
  const go = async (hash) => {
    await page.goto(base + '#' + hash, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.page:not(.page-loading)', { timeout: 20000 });
    await sleep(500);
  };
  const clickText = async (re) => {
    const ok = await page.evaluate((src) => {
      const r = new RegExp(src);
      const b = [...document.querySelectorAll('button')].find((x) => r.test(x.textContent.trim()) && x.offsetParent);
      if (b) b.click();
      return !!b;
    }, re.source);
    if (!ok) throw new Error(`${app}/${lang}: không thấy nút ${re}`);
  };

  // 1. thư viện (lần mở đầu: chờ thêm bài mẫu)
  await go('/');
  await page.waitForSelector('.song-list li, ul li a[href*="#/song/"]', { timeout: 20000 });
  await sleep(800);
  await snap(0);
  // 2. trang bài hát, từ đầu trang
  await go(`/song/${cfg.song}`);
  await page.waitForSelector('.tabview .nt', { timeout: 20000 });
  await snap(1);
  // 3. học
  await go('/learn');
  await snap(2);
  // 4. luyện tập riêng của nhạc cụ
  await go(cfg.practice);
  await snap(3);
  // 5. dò nốt: micro giả phát một nốt chuẩn
  await go('/tuner');
  await clickText(/Bật micro|Turn on mic|Mic on|Start mic/i);
  await page.evaluate((hz) => window.__tone(hz), cfg.hz);
  await sleep(1500);
  await snap(4);
  await page.evaluate(() => window.__tone(0));
  // 6. theo dõi: chơi 17 nốt đầu bài, app tự cuộn theo
  await go(`/song/${cfg.song}`);
  await page.waitForSelector('.tabview .nt', { timeout: 20000 });
  const midis = await page.evaluate(async (id) => {
    const { db } = await import('/src/lib/db.ts');
    const { parseTab, flatten } = await import('/src/lib/tabText.ts');
    const s = await db.songs.get(id);
    return flatten(parseTab(s.body, s.harpKey, s.harpType ?? 'diatonic')).filter((e) => e.midi !== null).map((e) => e.midi);
  }, cfg.song);
  await clickText(/^Theo dõi$|^Follow$/);
  await sleep(1200);
  for (let i = 0; i < 17; i++) {
    await page.evaluate((m) => window.__tone(440 * 2 ** ((m - 69) / 12)), midis[i]);
    await sleep(380);
    if (i < 16) { await page.evaluate(() => window.__tone(0)); await sleep(140); }
  }
  await sleep(900);
  const status = await page.evaluate(() => document.querySelector('.follow-bar')?.textContent ?? '');
  await snap(5);
  await page.evaluate(() => window.__tone(0));

  // ảnh landing: 1 = trang bài, 2 = thư viện, 3 = luyện tập (360×640 webp)
  const suffix = lang === 'en' ? '.en' : '';
  for (const [n, src] of [[1, shots[1]], [2, shots[0]], [3, shots[3]]]) {
    const data = fs.readFileSync(src).toString('base64');
    const webp = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 360; c.height = 640;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, 360, 640);
      return c.toDataURL('image/webp', 0.82).split(',')[1];
    }, data);
    fs.writeFileSync(path.join(repo, 'landing', 'shots', `${cfg.land}-${n}${suffix}.webp`), Buffer.from(webp, 'base64'));
  }
  console.log(`${app}/${lang}: xong · theo dõi: ${status.replace(/\s+/g, ' ').trim()}${errors.length ? ' · LỖI: ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--lang=vi-VN'],
});
try {
  for (const app of appArg.split(',')) for (const lang of langArg.split(',')) await shoot(browser, app, lang);
} finally {
  await browser.close();
}
