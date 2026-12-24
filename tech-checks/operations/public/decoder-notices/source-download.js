'use strict';
const filename = 'cos-preview-corresponding-source.tar.gz';
const sizes = [4194304,4194304,4194304,4067853];
const expected = '8fe76bd3069496ac33c2c1f05c3ac349a71e872c5fb0813f9a126e72e81242ad';
const button = document.getElementById('archive');
const status = document.getElementById('status');
button.addEventListener('click', async () => {
  button.disabled = true;
  let url;
  try {
    if (!globalThis.crypto?.subtle) throw new Error('Secure download verification unavailable.');
    const bytes = new Uint8Array(sizes.reduce((a,b)=>a+b,0));
    let offset = 0;
    for (let i=0; i<sizes.length; i++) {
      status.textContent = 'Downloading source part ' + (i+1) + ' of ' + sizes.length + '…';
      const response = await fetch('./'+filename+'.part0'+i, {credentials:'omit',redirect:'error',mode:'same-origin'});
      if (!response.ok) throw new Error('Source part unavailable.');
      const part = new Uint8Array(await response.arrayBuffer());
      if (part.length !== sizes[i]) throw new Error('Source part size mismatch.');
      bytes.set(part, offset);
      offset += part.length;
    }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), b=>b.toString(16).padStart(2,'0')).join('');
    if (hash !== expected) throw new Error('Source archive integrity mismatch.');
    url = URL.createObjectURL(new Blob([bytes], {type:'application/gzip'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    status.textContent = 'Verified complete source archive download started.';
  } catch {
    status.textContent = 'Complete download could not be verified. Use the four individual links below.';
  } finally {
    if (url) setTimeout(()=>URL.revokeObjectURL(url), 60000);
    button.disabled = false;
  }
});
