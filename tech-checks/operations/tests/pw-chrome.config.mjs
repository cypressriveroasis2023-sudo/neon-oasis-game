import base from './playwright.config.mjs';
export default {
  ...base,
  retries: 0,
  reporter: [['list']],
  projects: base.projects.map(p => ({...p, use: {...p.use, channel: 'chrome'}})),
};
