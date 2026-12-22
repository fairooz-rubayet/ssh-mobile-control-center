const net = require('net');
const args = process.argv.slice(2);
const getArg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 && args[i+1] ? args[i+1] : def; };
const TARGET_HOST = getArg('target-host', process.env.TARGET_HOST || '127.0.0.1');
const TARGET_PORT = Number(getArg('target-port', process.env.TARGET_PORT || 5901));
const LISTEN_PORT = Number(getArg('listen-port', process.env.LISTEN_PORT || 5901));
const server = net.createServer((client) => {
  const remote = net.connect(TARGET_PORT, TARGET_HOST);
  client.pipe(remote);
  remote.pipe(client);
  const cleanup = () => { try{client.destroy();}catch{} try{remote.destroy();}catch{} };
  client.on('error', cleanup); remote.on('error', cleanup);
  client.on('close', cleanup); remote.on('close', cleanup);
});
server.on('error', (e) => { console.error('proxy error', e.message); process.exit(1); });
server.listen(LISTEN_PORT, '127.0.0.1', () => console.log('proxy up ' + LISTEN_PORT + ' -> ' + TARGET_HOST + ':' + TARGET_PORT));
