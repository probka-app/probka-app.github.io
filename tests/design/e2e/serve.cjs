// static server for the preview site that applies _headers (CSP etc.)
const http=require("http"),fs=require("fs"),path=require("path");
const root=process.argv[2], port=+process.argv[3]||8787;
const hdr={};fs.readFileSync(path.join(root,"_headers"),"utf8").split("\n").forEach(l=>{const m=l.match(/^\s+([\w-]+):\s*(.*)$/);if(m)hdr[m[1]]=m[2];});
const T={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".json":"application/json",".png":"image/png",".svg":"image/svg+xml",".webmanifest":"application/manifest+json",".txt":"text/plain"};
http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split("?")[0].split("#")[0]);let f=path.join(root,p);if(!f.startsWith(root)){r.writeHead(403);return r.end();}
 if(fs.existsSync(f)&&fs.statSync(f).isDirectory())f=path.join(f,"index.html");
 if(!fs.existsSync(f)){const nf=path.join(root,"404.html");r.writeHead(404,{...hdr,"Content-Type":"text/html; charset=utf-8"});return fs.existsSync(nf)?fs.createReadStream(nf).pipe(r):r.end("404");}   // as GitHub Pages: 404.html
 r.writeHead(200,{...hdr,"Content-Type":T[path.extname(f)]||"application/octet-stream"});fs.createReadStream(f).pipe(r);}).listen(port,()=>console.log("serving",root,port));
