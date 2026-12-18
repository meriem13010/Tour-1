const http = require('http'), fs = require('fs'), path = require('path');
const lib = require('tiktok-live-connector');
const Conn = lib.TikTokLiveConnection || lib.WebcastPushConnection;
const USER = process.env.TIKTOK_USER || 'millie.labeille';
const KEY = process.env.ADMIN_KEY || 'tour';
const PORT = process.env.PORT || 3000;
let floors = [], clients = [], seen = {};

function send(o) {
  const s = 'data: ' + JSON.stringify(o) + '\n\n';
  clients.forEach(c => c.write(s));
}
function addFloor(name, photo) {
  const k = String(name).toLowerCase();
  if (seen[k]) return;
  seen[k] = 1;
  const f = { n: floors.length + 1, name: String(name), p: photo || '' };
  floors.push(f);
  send({ type: 'floor', floor: f });
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('data: ' + JSON.stringify({ type: 'init', floors }) + '\n\n');
    clients.push(res);
    req.on('close', () => { clients = clients.filter(c => c !== res); });
    return;
  }
  if (u.pathname === '/test' && u.searchParams.get('key') === KEY) {
    addFloor(u.searchParams.get('name') || 'Test' + (Date.now() % 1000), '');
    res.end('ok');
    return;
  }
  if (u.pathname === '/reset' && u.searchParams.get('key') === KEY) {
    floors = []; seen = {};
    send({ type: 'init', floors });
    res.end('ok');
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
  c.on('follow', d => {
    const u = d.user || d;
    const pp = u.profilePicture;
    const photo = d.profilePictureUrl || u.profilePictureUrl ||
      (pp && (Array.isArray(pp.url) ? pp.url[0] : pp.url)) ||
      (pp && pp.urls && pp.urls[0]) || '';
    addFloor(d.nickname || u.nickname || d.uniqueId || u.uniqueId || 'Abonné', photo);
  });
  c.on('disconnected', again);
  c.on('streamEnd', again);
}
start();
