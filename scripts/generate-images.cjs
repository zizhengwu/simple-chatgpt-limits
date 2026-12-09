const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.resolve(__dirname, '..');

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  try {
    const page = await browser.newPage();
    const source = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'store/source.png')).toString('base64');
    const iconSource = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'icons/icon.svg')).toString('base64');
    const images = await page.evaluate(async ({ source, iconSource }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const icon = new Image();
      icon.src = iconSource;
      await icon.decode();
      const outputs = {};
      function make(name, width, height, draw) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingQuality = 'high';
        draw(ctx);
        outputs[name] = canvas.toDataURL('image/png').split(',')[1];
      }
      function text(ctx, label, x, y, size, bold = false, color = '#171717') {
        ctx.fillStyle = color;
        ctx.font = `${bold ? 600 : 400} ${size}px Arial`;
        ctx.fillText(label, x, y);
      }
      function connector(ctx, points) {
        ctx.strokeStyle = '#b4b4b4';
        ctx.lineWidth = 1;
        ctx.beginPath();
        points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        ctx.stroke();
      }
      function roundedRect(ctx, x, y, w, h, r, stroke, lineWidth = 2) {
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.stroke();
        ctx.restore();
      }
      // Source capture is 3000x1980 (1000x660 at 3x DPR).
      // Full sidebar (52px rail + 288px panel), cropped cleanly above clipped bottom text: (0, 0, 1020, 1962)
      // Limits badge in the narrow rail: (6, 1518, 144, 186)
      make('store/screenshot-1280x800.png', 1280, 800, ctx => {
        // Place the full sidebar on the right so the left-edge rail faces the callout cleanly.
        const sx = 860, sy = 32, sw = 383, sh = 736;
        const scale = sh / 1962;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 10);
        ctx.clip();
        ctx.drawImage(image, 0, 0, 1020, 1962, sx, sy, sw, sh);
        ctx.restore();
        roundedRect(ctx, sx + 0.5, sy + 0.5, sw - 1, sh - 1, 10, '#e5e7eb', 1);

        // Highlight the limits block on the rail.
        const bx = sx + 6 * scale;
        const by = sy + 1518 * scale;
        const bw = 144 * scale;
        const bh = 186 * scale;
        roundedRect(ctx, bx, by, bw, bh, 5, '#ef4444', 2);

        text(ctx, 'Simple ChatGPT Limits', 72, 200, 48, true);
        text(ctx, 'Remaining limits and reset times.', 72, 256, 24, false, '#606060');

        // Zoomed view of the bottom rail (limits block + built-in usage meter + profile avatar).
        const zx = 508, zy = 296, zw = 152, zh = 450;
        const zScale = zh / 462;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(zx, zy, zw, zh, 12);
        ctx.clip();
        ctx.drawImage(image, 0, 1500, 156, 462, zx, zy, zw, zh);
        ctx.restore();
        roundedRect(ctx, zx + 0.5, zy + 0.5, zw - 1, zh - 1, 12, '#e5e7eb', 1);

        const zbx = zx + 6 * zScale;
        const zby = zy + (1518 - 1500) * zScale;
        const zbw = 144 * zScale;
        const zbh = 186 * zScale;
        roundedRect(ctx, zbx, zby, zbw, zbh, 8, '#ef4444', 3);

        connector(ctx, [
          [bx - 2, by + bh / 2],
          [760, by + bh / 2],
          [760, zby + zbh / 2],
          [zx + zw + 4, zby + zbh / 2]
        ]);
      });
      make('store/promo-440x280.png', 440, 280, ctx => {
        const sx = 297, sy = 8, sw = 135, sh = 264;
        const scale = sh / 1962;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 6);
        ctx.clip();
        ctx.drawImage(image, 0, 0, 1020, 1962, sx, sy, sw, sh);
        ctx.restore();
        roundedRect(ctx, sx + 0.5, sy + 0.5, sw - 1, sh - 1, 6, '#e5e7eb', 1);

        const bx = sx + 6 * scale;
        const by = sy + 1518 * scale;
        const bw = 144 * scale;
        const bh = 186 * scale;
        roundedRect(ctx, bx, by, bw, bh, 3, '#ef4444', 1.5);

        text(ctx, 'Simple ChatGPT', 18, 48, 26, true);
        text(ctx, 'Limits', 18, 78, 26, true);
        text(ctx, 'Limits · Reset times', 18, 106, 15, false, '#606060');

        const zx = 114, zy = 124, zw = 112, zh = 144;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(zx, zy, zw, zh, 8);
        ctx.clip();
        ctx.drawImage(image, 6, 1518, 144, 186, zx, zy, zw, zh);
        ctx.restore();
        roundedRect(ctx, zx, zy, zw, zh, 8, '#ef4444', 2.5);

        connector(ctx, [
          [bx - 2, by + bh / 2],
          [262, by + bh / 2],
          [262, zy + zh / 2],
          [zx + zw + 3, zy + zh / 2]
        ]);
      });
      for (const size of [16, 32, 48, 128]) {
        make(`icons/icon-${size}.png`, size, size, ctx => {
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(icon, 0, 0, size, size);
        });
      }
      return outputs;
    }, { source, iconSource });
    for (const [name, data] of Object.entries(images)) {
      fs.writeFileSync(path.join(root, name), Buffer.from(data, 'base64'));
      console.log(name);
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
