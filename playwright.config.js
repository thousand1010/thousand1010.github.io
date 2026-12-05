import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'./tests/browser',timeout:30000,fullyParallel:true,
  use:{baseURL:process.env.TEST_BASE_URL ?? 'http://127.0.0.1:3000',trace:'retain-on-failure',serviceWorkers:'block'},
  projects:[
    {name:'desktop-chromium',use:{...devices['Desktop Chrome'],launchOptions:{executablePath:process.env.CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium',args:['--no-sandbox']}}},
    {name:'iphone-webkit',use:{...devices['iPhone 13']}}
  ],
  webServer:process.env.TEST_BASE_URL ? undefined : {command:'npm run serve',url:'http://127.0.0.1:3000',reuseExistingServer:true}
});
