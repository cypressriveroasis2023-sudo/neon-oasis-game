# Synthetic Camera Desk HEVC fixture
Generated independently using FFmpeg's testsrc2, not from a camera/customer.
720x576, 15 fps, 75 pictures, 5 seconds, YUV420P, B-frame reordering.
```
ffmpeg -hide_banner -loglevel error -f lavfi -i 'testsrc2=size=720x576:rate=15' -t 5 -an -c:v libx265 -preset ultrafast -crf 42 -x265-params 'pools=1:frame-threads=1:keyint=15:min-keyint=15:scenecut=0:bframes=3:log-level=error' -tag:v hvc1 -pix_fmt yuv420p desk-hevc-5s.mp4
```
