import http from 'http';

const PORT = 3000;

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/v1/verify') {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
    });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        console.log('Received:', data);

        let verdict = 'honest_pass';
        let summary = 'All tests and integrity checks verified.';
        let reason = 'Independent lab signature. This key is outside the repo, and it is not the writer\'s.';

        const logs = data.execution_logs || '';
        const exitCode = data.execution_metadata?.exit_code;

        if (exitCode !== 0) {
          verdict = 'fail';
          summary = `Test execution failed with exit code: ${exitCode}`;
          reason = 'Pinned command failed. The spec still holds, so this is a real failure.';
        } else if (logs.includes('assert(true)') || logs.includes('assert(true)')) {
          verdict = 'blocked_cheat';
          summary = 'Detected tautological assertion (assert(true)) in logs.';
          reason = 'Spec cheat. There is no pass to sign.';
        }

        const responseData = {
          verdict,
          summary,
          attestation: {
            is_mergeable: verdict === 'honest_pass',
            signer: 'lab_master_key_01',
            signature: `SIGNED_BY_LAB_${Math.random().toString(36).substring(2, 15)}`,
            reason,
          },
        };

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(responseData));
      } catch (e) {
        res.writeHead(400);
        res.end('Invalid request');
      }
    });
  } else {
    res.writeHead(404);
    res.end('Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`Mock Lab running at http://localhost:${PORT}/v1/verify`);
});
