import { chromium } from '../../../../node_modules/@playwright/test/index.mjs';
import fs from 'node:fs/promises';
const out=new URL('./',import.meta.url);
const server=await chromium.launchServer({channel:'chrome',headless:true});
await fs.writeFile(new URL('endpoint.txt',out),server.wsEndpoint());
console.log(server.wsEndpoint());
setInterval(()=>{},10000);
