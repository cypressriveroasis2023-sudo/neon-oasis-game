// The field jobs screens alone, in the installed Chrome, at a phone, a tablet and a desk width. No preview server:
// each spec serves the real page files itself and stands in for the sign-in and the function.
import {defineConfig} from '@playwright/test';
const use=(width,height)=>({browserName:'chromium',viewport:{width,height},deviceScaleFactor:2,launchOptions:{executablePath:process.env.COS_TEST_CHROMIUM||'/usr/bin/google-chrome',args:['--no-sandbox']}});
export default defineConfig({testDir:'.',testMatch:['my-jobs.browser.spec.mjs','field-job-review.browser.spec.mjs'],timeout:60000,expect:{timeout:10000},fullyParallel:false,workers:1,retries:0,reporter:[['list']],outputDir:'../test-results-field-jobs',
  use:{baseURL:'http://127.0.0.1:4173',trace:'off'},projects:[{name:'phone',use:use(390,844)},{name:'tablet',use:use(1024,768)},{name:'desk',use:use(1440,900)}]});
