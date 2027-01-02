'use strict';
/**
 * A port nothing listens on, for a server a test is about to start. (Not one of the system's own choosing, listen(0): those are
 * also handed out to connections going out, and between this answer and the server's start another test's now and then got it:
 * "Port 38307 is already in use", once in a few hundred runs of them all.)
 */
const net = require('net');
module.exports = function freePort(host = '127.0.0.1') {
  return new Promise((ok, no) => {
    let tries = 0;
    const next = () => {
      const port = 15000 + Math.floor(Math.random() * 17000), s = net.createServer();
      s.once('error', (e) => (++tries < 50 ? next() : no(e)));
      s.listen(port, host, () => s.close(() => ok(port)));
    };
    next();
  });
};
