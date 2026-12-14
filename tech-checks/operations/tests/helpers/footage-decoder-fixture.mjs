/** Orchestration fixture only. Some CI Chromium builds do not include H.264 decoding. The invalid-video case
 *  exercises the real decoder failure; these tests supply a known decoded frame to reach the finder itself. */
export async function syntheticFootageDecoder(page) {
  await page.addInitScript(() => {
    class FixtureVideoDecoder {
      static async isConfigSupported(config) { return {supported:true,config}; }
      constructor({output}) { this.output=output; this.closed=false; }
      configure() {}
      decode() {
        const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
        const context=canvas.getContext('2d');context.fillStyle='#9db9dc';context.fillRect(0,0,640,360);
        context.fillStyle='#314f35';context.fillRect(40,220,560,140);
        queueMicrotask(()=>{if(!this.closed)this.output(new VideoFrame(canvas,{timestamp:0}));});
      }
      async flush() {}
      close() { this.closed=true; }
    }
    Object.defineProperty(window,'VideoDecoder',{configurable:true,value:FixtureVideoDecoder});
  });
}
