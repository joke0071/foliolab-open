import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const script=readFileSync(new URL('../tools/playwright-noble-apt.sh',import.meta.url),'utf8');
const microsoft='deb [arch=amd64,arm64,armhf signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/24.04/prod noble main\n';
const ubuntu='deb https://archive.ubuntu.com/ubuntu noble main universe\n';

test('Noble browser setup only parks the exact hosted Microsoft list and propagates failures',t=>{
 const dir=mkdtempSync(join(tmpdir(),'noble-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'microsoft-prod.list'),other=join(dir,'ubuntu.list');
 writeFileSync(other,ubuntu);
 const run=(runner='github-hosted',fail=false)=>spawnSync('bash',['-c',
  'sudo(){ '+(fail?'return 17':'"$@"')+'; }\n'+script.replace('/etc/apt/sources.list.d/', './')],
  {cwd:dir,env:{PATH:'/usr/bin:/bin',RUNNER_ENVIRONMENT:runner}}).status;
 assert.equal(run(),0);
 for(const value of [ubuntu,microsoft+ubuntu,microsoft.replace('24.04','22.04'),microsoft.replace('https:','http:')]){
  writeFileSync(path,value);
  assert.equal(run(),1);assert.equal(readFileSync(path,'utf8'),value);
 }
 writeFileSync(path,microsoft);
 assert.equal(run('self-hosted'),0);assert.ok(existsSync(path));
 assert.equal(run('github-hosted',true),17);assert.ok(existsSync(path));
 assert.equal(run(),0);assert.equal(run(),0);assert.ok(!existsSync(path));
 assert.equal(readFileSync(path+'.disabled','utf8'),microsoft);
 writeFileSync(path,microsoft);assert.equal(run(),1);
 rmSync(path);rmSync(path+'.disabled');symlinkSync(other,path);
 assert.equal(run(),1);assert.equal(readFileSync(other,'utf8'),ubuntu);
});

test('all pinned Linux dependency installs retain the exact setup, versions and browser commands',()=>{
 for(const [name,count] of [['import',2],['live-initialization-diagnostics',1]]){
  const workflow=readFileSync(new URL('../.github/workflows/'+name+'.yml',import.meta.url),'utf8');
  const installs=workflow.split('\n').filter(line=>line.includes('playwright install --with-deps'));
  assert.equal(installs.length,count);
  assert.equal(workflow.match(/^          bash tools\/playwright-noble-apt\.sh\n          npm install --no-save playwright@1\.64\.1 axe-core@4\.10\.3.*\n          (?:DEBUG=pw:install )?npx playwright install --with-deps /gm)?.length,count);
 }
});
