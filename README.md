# Before and After tool

A little utility for making short before/after slider videos of photo edits for Instagram: 9:16 (Stories, Reels) and 3:4 (posts), live at beforeandafter.futc.de.

- Drag and drop (or click, or paste) the before and after photo; dropping both at once fills both slots.
- A live preview shows the result while you change format, background, length and the optional "LR presets linked in bio" line.
- Export renders each frame offline and encodes it with WebCodecs (H.264, 2160 px wide, 60 fps) into a real MP4 via [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (`vendor/`, MIT). Nothing is screen-recorded, so the video doesn't stutter, and every current browser (Chrome, Safari, Firefox/Zen) gets an MP4. If a browser can't encode 2160p60, it falls back to 30 fps, then to 1080 px wide.
- Everything runs in the browser; photos never leave the computer. Static files, no build step.

# License
The code in this project is licensed under GPLv3, except `vendor/mp4-muxer.js` (MIT, see `vendor/mp4-muxer.LICENSE`) and all images, which are not free to use.
