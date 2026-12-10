// PM2 process file for a plain VPS:  pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup
module.exports = { apps: [{ name: 'citizen-assist', script: 'server.js', instances: 1, max_memory_restart: '600M', env: { NODE_ENV: 'production', PORT: 3000 } }] };
