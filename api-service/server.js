import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {createApiHandler,MAX_BODY_BYTES} from './handler.js';

export function createRoiServer({env=process.env,handler=createApiHandler()}={}) {
  return createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:10000},async(req,res)=> {
    try {
      if(!req.url.startsWith('/') || req.url.startsWith('//')){res.writeHead(400).end();return;}
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY_BYTES){res.writeHead(413,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({error:{code:'BODY_TOO_LARGE',message:'リクエストは16 KiB以下にしてください。'}}));return;}chunks.push(chunk);}
      const request=new Request(new URL(req.url,'http://127.0.0.1:'+req.socket.localPort),{
        method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
      const response=await handler(request,env);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
    } catch {if(!res.headersSent)res.writeHead(400,{'Cache-Control':'no-store'});res.end();}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.env.API_PUBLIC!=='true' && (!process.env.ROI_API_KEY || process.env.ROI_API_KEY.length<24)) {
    process.stderr.write('ROI_API_KEYを24文字以上で設定してください。認証なしで使う場合のみAPI_PUBLIC=trueを明示してください。\n');process.exitCode=1;
  } else {
    const port=Number(process.env.PORT ?? 3002),host=process.env.HOST ?? '127.0.0.1';
    if(!Number.isInteger(port) || port<1 || port>65535)throw new Error('PORTが不正です。');
    const server=createRoiServer();server.listen(port,host,()=>process.stdout.write(`Hyperliquid ROI API: http://${host}:${port}\n`));
  }
}
