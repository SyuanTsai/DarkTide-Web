export function workflowStep(source, name) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const matches = lines.flatMap((line, i) => line === `      - name: ${name}` ? [i] : []);
  if (matches.length !== 1) throw new Error(`Expected exactly one step named ${name}; found ${matches.length}`);
  const start = matches[0];
  let end = start + 1;
  while (end < lines.length && !/^      - (?:name:|uses:)/.test(lines[end])) end++;
  const run = lines.slice(start + 1, end).findIndex(line => line === '        run: |');
  if (run < 0) throw new Error(`Step ${name} has no run: | block`);
  const body = [];
  for (const line of lines.slice(start + 2 + run, end)) {
    if (line && !line.startsWith('          ')) break;
    body.push(line ? line.slice(10) : '');
  }
  return body.join('\n');
}
