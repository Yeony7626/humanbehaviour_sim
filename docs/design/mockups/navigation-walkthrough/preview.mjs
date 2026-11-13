import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const folder=path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(folder,'../../../..');
const prefix='/docs/design/mockups/navigation-walkthrough/';
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.woff2':'font/woff2'};
http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');const name=decodeURIComponent(url.pathname==='/'?prefix+'index.html':url.pathname);if(!(name.startsWith(prefix)||name==='/fixtures/plans/arch540-a-private-offices.json'||name.startsWith('/packages/ui/public/fonts/')))throw new Error();const file=path.resolve(root,'.'+name);if(!file.startsWith(root+path.sep))throw new Error();const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data)}catch{res.writeHead(404);res.end('Not found')}}).listen(8772,'127.0.0.1',()=>console.log('Walkthrough: http://127.0.0.1:8772/'));
