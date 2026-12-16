// Single-user loopback server. No user credentials in configuration or files.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {randomBytes} from 'node:crypto'
import worker from './worker.mjs'
const origin='http://localhost:8743'
const env={PERSONAL:true,SESSION_SECRET:randomBytes(32).toString('hex')}
const files={'/':'index.html','/app.js':'app.js'}
createServer(async(req,res)=>{
 try{
  if(req.headers.host!=='localhost:8743')return res.writeHead(403).end()
  const url=new URL(req.url,origin)
  if(url.origin!==origin)return res.writeHead(403).end()
  if(Object.hasOwn(files,url.pathname)){
   const data=await readFile(new URL('./public/'+files[url.pathname],import.meta.url))
   return res.writeHead(200,{'Content-Type':url.pathname==='/'?'text/html; charset=utf-8':'text/javascript','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}).end(data)
  }
  if(!url.pathname.startsWith('/api/'))return res.writeHead(404).end()
  const chunks=[]
  let n=0
  for await(const chunk of req){if((n+=chunk.length)>16384)return res.writeHead(413).end();chunks.push(chunk)}
  const response=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,body:n?Buffer.concat(chunks):undefined}),env)
  const headers=Object.fromEntries(response.headers)
  headers['set-cookie']=response.headers.getSetCookie()
  res.writeHead(response.status,headers).end(await response.text())
 }catch{res.writeHead(400).end()}
}).listen(8743,'127.0.0.1',()=>console.log(origin+'/#conexiones'))
