import { spawnSync } from 'node:child_process';

const APPROVED_ADVISORIES = new Map([
  [
    'https://github.com/advisories/GHSA-qwww-vcr4-c8h2',
    'Không áp dụng: hai frontend là SPA Vite, không dùng React Router RSC hoặc Server Actions.',
  ],
]);

const npmExecutable = process.env.npm_execpath;
const command = npmExecutable ? process.execPath : 'npm';
const args = npmExecutable
  ? [npmExecutable, 'audit', '--json']
  : ['audit', '--json'];
const result = spawnSync(command, args, {
  encoding: 'utf8',
  shell: false,
});

if (result.error) {
  console.error(`Không thể chạy npm audit: ${result.error.message}`);
  process.exit(1);
}

let report;
try {
  report = JSON.parse(result.stdout);
} catch {
  console.error('npm audit không trả về JSON hợp lệ.');
  if (result.stderr) console.error(result.stderr.trim());
  process.exit(1);
}
if (report.error || (result.status !== 0 && !report.metadata)) {
  const detail = report.error?.summary || report.error?.detail || report.message || result.stderr;
  console.error(`npm audit thất bại: ${String(detail || 'không rõ nguyên nhân').trim()}`);
  process.exit(1);
}

const vulnerabilities = Object.values(report.vulnerabilities ?? {});
const advisoryUrls = new Set(
  vulnerabilities.flatMap((vulnerability) =>
    (vulnerability.via ?? [])
      .filter((item) => typeof item === 'object' && item.url)
      .map((item) => item.url),
  ),
);

const vulnerabilityByName = new Map(
  vulnerabilities.map((vulnerability) => [vulnerability.name, vulnerability]),
);

function isApproved(vulnerability, visited = new Set()) {
  if (!vulnerability || visited.has(vulnerability.name)) return false;
  const nextVisited = new Set(visited).add(vulnerability.name);
  const causes = vulnerability.via ?? [];
  if (causes.length === 0) return false;

  return causes.every((cause) => {
    if (typeof cause === 'object') {
      return Boolean(cause.url && APPROVED_ADVISORIES.has(cause.url));
    }
    return isApproved(vulnerabilityByName.get(cause), nextVisited);
  });
}

const unapprovedVulnerabilities = vulnerabilities.filter(
  (vulnerability) => !isApproved(vulnerability),
);

if (unapprovedVulnerabilities.length > 0) {
  console.error('Phát hiện cảnh báo dependency chưa được thẩm định:');
  for (const vulnerability of unapprovedVulnerabilities) {
    console.error(`- ${vulnerability.name}`);
  }
  process.exit(1);
}

if (vulnerabilities.length === 0) {
  console.log('Không có cảnh báo bảo mật dependency đã biết.');
  process.exit(0);
}

for (const url of advisoryUrls) {
  console.log(`Ngoại lệ đã thẩm định: ${url}`);
  console.log(`  ${APPROVED_ADVISORIES.get(url)}`);
}
console.log('Không phát hiện cảnh báo dependency ngoài danh sách đã thẩm định.');
