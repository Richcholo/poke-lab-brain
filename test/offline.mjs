import {syncBuiltinESMExports} from 'node:module';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import dgram from 'node:dgram';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';

const denied = () => { throw new Error('External network access is forbidden in the offline benchmark'); };
globalThis.fetch = denied;
net.connect = net.createConnection = tls.connect = http.request = http.get = https.request = https.get = denied;
net.Socket.prototype.connect = denied;
dgram.createSocket = denied;
for (const module of [dns, dnsPromises]) {
  for (const key of Object.keys(module).filter(key => /^(lookup|resolve|reverse)/.test(key))) module[key] = denied;
}
syncBuiltinESMExports();
