const http = require('http'), fs = require('fs'), path = require('path');
const lib = require('tiktok-live-connector');
const Conn = lib.TikTokLiveConnection || lib.WebcastPushConnection;
const USER = process.env.TIKTOK_USER || 'millie.labeille';
const KEY = process.env.ADMIN_KEY || 'tour';
const PORT = process.env.PORT || 3000;
const SONS = path.join(__dirname, 'sons');
let floors = [], clients = [], seen = {}, queue = [], total = 0;

function send(o) {
  const s = 'data: ' + JSON.stringify(o) + '\n\n';
  clients.forEach(c => c.write(s));
}
function who(d) {
  const u = d.user || d;
  const pp = u.profilePicture;
  const name = d.nickname || u.nickname || d.uniqueId || u.uniqueId || 'Visiteur';
  return {
    name: String(name),
    key: String(d.uniqueId || u.uniqueId || name).toLowerCase(),
    photo: d.profilePictureUrl || u.profilePictureUrl ||
      (pp && (Array.isArray(pp.url) ? pp.url[0] : pp.url)) ||
      (pp && pp.urls && pp.urls[0]) || '',
    fol: Number((d.followInfo || u.followInfo || {}).followerCount) || 0
  };
}
function enqueue(d, kind) {
  const w = who(d);
  if (kind === 'gift') {
    queue.unshift(Object.assign({ kind }, w));
    send({ type: 'queue', n: queue.length });
    return;
  }
  if (seen[w.key]) return;
  seen[w.key] = 1;
  queue.push(Object.assign({ kind }, w));
  send({ type: 'queue', n: queue.length });
}
setInterval(() => {
  const q = queue.shift();
  if (!q) return;
  total++;
  const f = { n: total, name: q.name, p: q.photo, kind: q.kind, fol: q.fol };
  floors.push(f);
  if (floors.length > 60) floors.shift();
  send({ type: 'floor', floor: f, queue: queue.length });
}, 2500);

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;
  if (p === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('data: ' + JSON.stringify({ type: 'init', floors, total, queue: queue.length }) + '\n\n');
    clients.push(res);
    req.on('close', () => { clients = clients.filter(c => c !== res); });
    return;
  }
  if (p === '/test' && u.searchParams.get('key') === KEY) {
    const nm = u.searchParams.get('name') || 'Test' + (Date.now() % 1000);
    enqueue({ nickname: nm, uniqueId: nm + Date.now() }, u.searchParams.get('kind') || 'follow');
    res.end('ok');
    return;
  }
  if (p === '/reset' && u.searchParams.get('key') === KEY) {
    floors = []; seen = {}; queue = []; total = 0;
    send({ type: 'init', floors, total, queue: 0 });
    res.end('ok');
    return;
  }
  if (p === '/sons-list') {
    let l = [];
    try { l = fs.readdirSync(SONS).filter(f => /\.(mp3|m4a|wav|ogg|aac)$/i.test(f)); } catch (e) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(l));
    return;
  }
  if (p.startsWith('/sons/')) {
    const f = path.join(SONS, path.basename(decodeURIComponent(p)));
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': d.length });
      res.end(d);
    });
    return;
  }
  fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, d) => {
    if (e) { res.writeHead(500); res.end('erreur'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(d);
  });
}).listen(PORT, () => console.log('Serveur prêt sur le port ' + PORT));

setInterval(() => clients.forEach(c => c.write(': ping\n\n')), 20000);

let retry = false;
function again() {
  if (retry) return;
  retry = true;
  setTimeout(() => { retry = false; start(); }, 30000);
}
function start() {
  const c = new Conn(USER);
  c.connect()
    .then(() => console.log('Connecté au live de ' + USER))
    .catch(e => { console.log('Pas de live ou erreur :', e && e.message ? e.message : e); again(); });
  c.on('follow', d => enqueue(d, 'follow'));
  c.on('chat', d => enqueue(d, 'chat'));
  c.on('gift', d => {
    if (d.giftType === 1 && !d.repeatEnd) return;
    enqueue(d, 'gift');
  });
  c.on('disconnected', again);
  c.on('streamEnd', again);
}
start();
