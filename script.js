'use strict';

// Before & After Video Maker
// Renders every frame offline and encodes it with WebCodecs (H.264) into a real MP4
// (vendor/mp4-muxer.js). No screen recording, so the result is smooth no matter how
// busy the browser is, and every browser that has WebCodecs gets the same MP4.

const FORMATS = {
    '9x16': { width: 2160, height: 3840, label: '9:16' },
    '3x4': { width: 2160, height: 2880, label: '3:4' },
};
const FPS = 60;
const CYCLES = 2;          // back-and-forth sweeps per video (keeps the loop seamless)
const HOLD = 0.12;         // share of each half-sweep the slider rests at either end
const TEXT = 'LR PRESETS LINKED IN BIO';
const FONT_FAMILY = 'Montserrat, Arial, sans-serif';

const $ = (id) => document.getElementById(id);

const state = {
    images: { before: null, after: null },   // { img, url, name, cache: Map }
    pickTarget: 'before',
    exporting: false,
    resultUrl: null,
    resultFile: null,
};

const els = {
    slots: { before: $('beforeSlot'), after: $('afterSlot') },
    fileInput: $('fileInput'),
    swapBtn: $('swapBtn'),
    photoNote: $('photoNote'),
    addText: $('addText'),
    exportBtn: $('exportBtn'),
    progress: $('progress'),
    progressBar: $('progressBar'),
    status: $('status'),
    result: $('result'),
    downloadLink: $('downloadLink'),
    shareBtn: $('shareBtn'),
    previewFrame: $('previewFrame'),
    previewCanvas: $('previewCanvas'),
    previewEmpty: $('previewEmpty'),
    previewCaption: $('previewCaption'),
    dropOverlay: $('dropOverlay'),
    appSection: $('appSection'),
};

// ---------- settings ----------

function settings() {
    const val = (name) => document.querySelector(`input[name="${name}"]:checked`).value;
    const format = val('format');
    return {
        format,
        ...FORMATS[format],
        background: val('bg') === 'black' ? '#000000' : '#ffffff',
        textColor: val('bg') === 'black' ? '#f2f2f2' : '#222222',
        duration: Number(val('duration')),
        addText: els.addText.checked,
    };
}

// ---------- animation ----------

const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// t in [0, 1) over the whole video. Returns how much of the image shows "after", 0..1.
// Starts and ends on the full "before", so the video loops without a jump.
function reveal(t) {
    const p = (t * CYCLES) % 1;
    if (p < HOLD) return 0;
    if (p < 0.5) return easeInOutCubic((p - HOLD) / (0.5 - HOLD));
    if (p < 0.5 + HOLD) return 1;
    return 1 - easeInOutCubic((p - 0.5 - HOLD) / (0.5 - HOLD));
}

// ---------- layout + drawing ----------

function textFont(size) {
    return `700 ${size}px ${FONT_FAMILY}`;
}

// All sizes are proportional to the canvas width, so the preview and the export match.
function layout(W, H, aspect, addText) {
    const margin = W * 0.046;
    const fontSize = W * 0.046;
    const gap = addText ? W * 0.035 : 0;
    const textBand = addText ? fontSize * 1.2 : 0;
    const maxW = W - 2 * margin;
    const maxH = H - 2 * margin - gap - textBand;

    let w = maxW;
    let h = w / aspect;
    if (h > maxH) {
        h = maxH;
        w = h * aspect;
    }
    w = Math.round(w);
    h = Math.round(h);
    const x = Math.round((W - w) / 2);
    const y = Math.round((H - (h + gap + textBand)) / 2);
    return { x, y, w, h, fontSize, textY: y + h + gap + textBand / 2 };
}

// Scaled once per size (high-quality downscale), then drawn 1:1 every frame.
// "Cover" fit, so an after image with a slightly different crop isn't stretched.
function scaled(entry, w, h) {
    const key = `${w}x${h}`;
    let c = entry.cache.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const iw = entry.img.naturalWidth;
    const ih = entry.img.naturalHeight;
    const s = Math.max(w / iw, h / ih);
    const sw = w / s;
    const sh = h / s;
    ctx.drawImage(entry.img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
    if (entry.cache.size > 6) entry.cache.clear();
    entry.cache.set(key, c);
    return c;
}

function drawFrame(ctx, W, H, t, opts) {
    const { before, after } = state.images;
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, W, H);

    const base = before || after;
    if (!base) return;
    const aspect = base.img.naturalWidth / base.img.naturalHeight;
    const L = layout(W, H, aspect, opts.addText);

    if (before && after) {
        const amount = reveal(t);
        // The line sweeps from right to left, revealing "after" on its right.
        const lineX = L.x + L.w * (1 - amount);
        ctx.drawImage(scaled(before, L.w, L.h), L.x, L.y);
        if (amount > 0) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(lineX, L.y, L.x + L.w - lineX, L.h);
            ctx.clip();
            ctx.drawImage(scaled(after, L.w, L.h), L.x, L.y);
            ctx.restore();
        }
        if (amount > 0 && amount < 1) {
            const lw = Math.max(2, W * 0.0037);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
            ctx.fillRect(lineX - lw / 2 - lw * 0.4, L.y, lw * 1.8, L.h);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(lineX - lw / 2, L.y, lw, L.h);
        }
    } else {
        ctx.drawImage(scaled(base, L.w, L.h), L.x, L.y);
    }

    if (opts.addText) {
        let size = L.fontSize;
        ctx.font = textFont(size);
        const maxTextW = W * 0.9;
        const measured = ctx.measureText(TEXT).width;
        if (measured > maxTextW) {
            size *= maxTextW / measured;
            ctx.font = textFont(size);
        }
        ctx.fillStyle = opts.textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(TEXT, W / 2, L.textY);
    }
}

// ---------- live preview ----------

const preview = {
    ctx: els.previewCanvas.getContext('2d', { alpha: false }),
    start: performance.now(),
};

function sizePreview() {
    const s = settings();
    els.previewFrame.dataset.format = s.format;
    const rect = els.previewFrame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round((w * s.height) / s.width));
    if (els.previewCanvas.width !== w || els.previewCanvas.height !== h) {
        els.previewCanvas.width = w;
        els.previewCanvas.height = h;
    }
}

function previewLoop(now) {
    requestAnimationFrame(previewLoop);
    if (state.exporting) return;
    const hasImage = state.images.before || state.images.after;
    els.previewEmpty.hidden = Boolean(hasImage);
    const s = settings();
    const t = ((now - preview.start) / (s.duration * 1000)) % 1;
    drawFrame(preview.ctx, els.previewCanvas.width, els.previewCanvas.height, t, s);
}

function updateCaption(text) {
    if (text) {
        els.previewCaption.textContent = text;
        return;
    }
    const s = settings();
    els.previewCaption.textContent = `${s.label} · ${s.width} × ${s.height} · ${FPS} fps · ${s.duration} s · MP4`;
}

// ---------- loading images ----------

function isImageFile(file) {
    return file && (file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif|heic|heif|tiff?)$/i.test(file.name));
}

async function loadImage(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try {
        await img.decode();
    } catch {
        URL.revokeObjectURL(url);
        throw new Error(`Couldn't read “${file.name}”. Your browser may not support this format (HEIC often isn't); export it as JPEG and try again.`);
    }
    return { img, url, name: file.name, cache: new Map() };
}

async function setImage(slot, file) {
    if (!isImageFile(file)) {
        showStatus(`“${file ? file.name : 'That'}” isn't an image.`, 'error');
        return;
    }
    try {
        const entry = await loadImage(file);
        const old = state.images[slot];
        if (old) URL.revokeObjectURL(old.url);
        state.images[slot] = entry;
        renderSlots();
        clearResult();
        showStatus('', '');
    } catch (e) {
        showStatus(e.message, 'error');
    }
}

// Two files at once: keep their order, unless exactly one name looks like the edit.
function orderPair(files) {
    const [a, b] = files;
    const editLike = (f) => /edit|after|final|export/i.test(f.name);
    if (editLike(a) && !editLike(b)) return [b, a];
    return [a, b];
}

async function handleFiles(fileList, slot) {
    const files = [...fileList].filter(isImageFile);
    if (!files.length) {
        if (fileList.length) showStatus('Those files are not images.', 'error');
        return;
    }
    if (files.length >= 2) {
        const [b, a] = orderPair(files);
        await Promise.all([setImage('before', b), setImage('after', a)]);
        return;
    }
    const target = slot || (!state.images.before ? 'before' : 'after');
    await setImage(target, files[0]);
}

function renderSlots() {
    for (const slot of ['before', 'after']) {
        const el = els.slots[slot];
        const entry = state.images[slot];
        const img = el.querySelector('.slot-img');
        const hint = el.querySelector('.slot-hint');
        if (entry) {
            img.src = entry.url;
            img.hidden = false;
            hint.textContent = entry.name;
            el.classList.add('filled');
        } else {
            img.hidden = true;
            img.removeAttribute('src');
            hint.textContent = 'Drop or click';
            el.classList.remove('filled');
        }
    }
    const { before, after } = state.images;
    els.swapBtn.disabled = !(before || after) || state.exporting;
    els.exportBtn.disabled = !(before && after) || state.exporting;

    let note = 'Tip: drop both photos at once anywhere on the page.';
    if (before && after) {
        const ra = before.img.naturalWidth / before.img.naturalHeight;
        const rb = after.img.naturalWidth / after.img.naturalHeight;
        if (Math.abs(ra - rb) / ra > 0.01) {
            note = 'The two photos have different proportions; the after photo is cropped to match the before.';
        } else {
            note = 'Looks good. Check the preview, then create the MP4.';
        }
    }
    els.photoNote.textContent = note;
    els.photoNote.classList.toggle('warn', note.startsWith('The two'));
}

// ---------- drag & drop, click, paste ----------

for (const slot of ['before', 'after']) {
    const el = els.slots[slot];
    el.addEventListener('click', () => {
        if (state.exporting) return;
        state.pickTarget = slot;
        els.fileInput.value = '';
        els.fileInput.click();
    });
    el.addEventListener('dragover', (e) => {
        e.preventDefault();
        el.classList.add('drag-over');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
    el.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove('drag-over');
        hideOverlay();
        if (!state.exporting) handleFiles(e.dataTransfer.files, e.dataTransfer.files.length > 1 ? null : slot);
    });
}

els.fileInput.addEventListener('change', () => {
    if (els.fileInput.files.length) handleFiles(els.fileInput.files, els.fileInput.files.length > 1 ? null : state.pickTarget);
});

els.swapBtn.addEventListener('click', () => {
    const { before, after } = state.images;
    state.images.before = after;
    state.images.after = before;
    renderSlots();
    clearResult();
});

let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
function hideOverlay() {
    dragDepth = 0;
    els.dropOverlay.hidden = true;
}
window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e) || state.exporting) return;
    dragDepth++;
    els.dropOverlay.hidden = false;
});
window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.hidden = true;
});
// Without this, dropping an image outside the slots would open it and leave the page.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
    e.preventDefault();
    hideOverlay();
    if (!state.exporting && e.dataTransfer) handleFiles(e.dataTransfer.files, null);
});

window.addEventListener('paste', (e) => {
    if (state.exporting || !e.clipboardData) return;
    const files = [...e.clipboardData.files].filter(isImageFile);
    if (files.length) handleFiles(files, null);
});

// ---------- settings events ----------

document.querySelectorAll('input[name="format"], input[name="bg"], input[name="duration"], #addText').forEach((input) => {
    input.addEventListener('change', () => {
        sizePreview();
        updateCaption();
        clearResult();
        preview.start = performance.now();
    });
});
window.addEventListener('resize', sizePreview);
if (window.ResizeObserver) new ResizeObserver(sizePreview).observe(els.previewFrame);

// ---------- status ----------

function showStatus(message, type) {
    els.status.textContent = message;
    els.status.className = `status${type ? ` status-${type}` : ''}`;
}

function setProgress(fraction) {
    els.progress.hidden = fraction === null;
    els.progressBar.style.width = `${Math.round((fraction || 0) * 100)}%`;
}

function clearResult() {
    if (state.exporting) return;
    els.result.hidden = true;
    if (state.resultUrl) URL.revokeObjectURL(state.resultUrl);
    state.resultUrl = null;
    state.resultFile = null;
    updateCaption();
}

// ---------- export ----------

// setTimeout is throttled to ~1/s in background tabs; a MessageChannel isn't, so
// switching tabs during export doesn't stall it.
const yieldChannel = new MessageChannel();
const yieldQueue = [];
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.();
const yieldToBrowser = () => new Promise((resolve) => {
    yieldQueue.push(resolve);
    yieldChannel.port2.postMessage(0);
});

async function pickEncoderConfigs(W, H) {
    const configs = [];
    const sizes = [[W, H], [W / 2, H / 2]];   // full 4K-wide, then Instagram's native 1080
    for (const [w, h] of sizes) {
        for (const fps of [FPS, 30]) {
            // High, Main, Baseline at level 5.2 (needed for 2160p60).
            for (const codec of ['avc1.640034', 'avc1.4d0034', 'avc1.420034']) {
                configs.push({
                    muxCodec: 'avc',
                    config: {
                        codec,
                        width: w,
                        height: h,
                        framerate: fps,
                        bitrate: w >= 2000 ? 40_000_000 : 16_000_000,
                        avc: { format: 'avc' },
                    },
                });
            }
        }
    }
    const supported = [];
    for (const c of configs) {
        try {
            const r = await VideoEncoder.isConfigSupported(c.config);
            if (r.supported) supported.push(c);
        } catch { /* invalid for this browser, skip */ }
    }
    return supported;
}

async function encode({ muxCodec, config }, opts, onProgress) {
    const { width: W, height: H, framerate: fps } = config;
    const totalFrames = Math.round(opts.duration * fps);
    const frameUs = 1e6 / fps;

    const muxer = new Mp4Muxer.Muxer({
        target: new Mp4Muxer.ArrayBufferTarget(),
        video: { codec: muxCodec, width: W, height: H, frameRate: fps },
        fastStart: 'in-memory',
    });

    let encodeError = null;
    const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => { encodeError = e; },
    });
    encoder.configure(config);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { alpha: false });

    try {
        for (let i = 0; i < totalFrames; i++) {
            if (encodeError) throw encodeError;
            drawFrame(ctx, W, H, i / totalFrames, opts);
            const frame = new VideoFrame(canvas, {
                timestamp: Math.round(i * frameUs),
                duration: Math.round(frameUs),
            });
            encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
            frame.close();
            while (encoder.encodeQueueSize > 4 && !encodeError) await yieldToBrowser();
            if (i % 4 === 0) {
                onProgress((i + 1) / totalFrames);
                await yieldToBrowser();
            }
        }
        await encoder.flush();
        if (encodeError) throw encodeError;
    } finally {
        if (encoder.state !== 'closed') encoder.close();
    }
    muxer.finalize();
    return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}

function timestampName(fmt) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `before-after-${fmt}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.mp4`;
}

async function exportVideo() {
    if (state.exporting || !state.images.before || !state.images.after) return;
    if (!('VideoEncoder' in window) || !('VideoFrame' in window)) {
        showStatus('This browser can’t encode video. Please update it, or use a current Chrome, Firefox, Safari or Zen.', 'error');
        return;
    }

    const opts = settings();
    clearResult();
    state.exporting = true;
    els.exportBtn.disabled = true;
    els.swapBtn.disabled = true;
    document.body.classList.add('is-exporting');
    setProgress(0);
    showStatus('Rendering…', '');

    try {
        await document.fonts.load(textFont(100)).catch(() => {});
        const candidates = await pickEncoderConfigs(opts.width, opts.height);
        if (!candidates.length) {
            throw new Error('This browser can’t encode H.264 (MP4) video. Please try Chrome or Safari.');
        }

        let blob = null;
        let used = null;
        let lastError = null;
        for (const c of candidates) {
            try {
                blob = await encode(c, opts, (f) => {
                    setProgress(f);
                    showStatus(`Rendering… ${Math.round(f * 100)}%`, '');
                });
                used = c.config;
                break;
            } catch (e) {
                console.warn('Encoder config failed, trying the next one', c.config, e);
                lastError = e;
                setProgress(0);
            }
        }
        if (!blob) throw lastError || new Error('Encoding failed.');

        const name = timestampName(opts.format);
        state.resultFile = new File([blob], name, { type: 'video/mp4' });
        state.resultUrl = URL.createObjectURL(blob);
        els.downloadLink.href = state.resultUrl;
        els.downloadLink.download = name;
        els.shareBtn.hidden = !(navigator.canShare && navigator.canShare({ files: [state.resultFile] }));
        els.result.hidden = false;
        const mb = (blob.size / 1e6).toFixed(1);
        updateCaption(`${opts.label} · ${used.width} × ${used.height} · ${used.framerate} fps · ${opts.duration} s · MP4 · ${mb} MB`);
        const reduced = used.width !== opts.width || used.framerate !== FPS;
        showStatus(reduced
            ? `Done. Your browser couldn’t encode ${opts.width} × ${opts.height} at ${FPS} fps, so this one is ${used.width} × ${used.height} at ${used.framerate} fps (still fine for Instagram).`
            : 'Done. Your MP4 is ready.', 'success');
        if (els.appSection.hidden) setTimeout(() => { els.appSection.hidden = false; }, 800);
    } catch (e) {
        console.error(e);
        showStatus(e.message || 'Something went wrong while creating the video. Please try again.', 'error');
    } finally {
        state.exporting = false;
        document.body.classList.remove('is-exporting');
        setProgress(null);
        renderSlots();
        preview.start = performance.now();
    }
}

els.exportBtn.addEventListener('click', exportVideo);

els.shareBtn.addEventListener('click', async () => {
    if (!state.resultFile) return;
    try {
        await navigator.share({ files: [state.resultFile] });
    } catch (e) {
        if (e.name !== 'AbortError') showStatus('Sharing failed; use Download instead.', 'error');
    }
});

// ---------- start ----------

sizePreview();
updateCaption();
renderSlots();
document.fonts.load(textFont(40)).catch(() => {});
requestAnimationFrame(previewLoop);
