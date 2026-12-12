import os
from pathlib import Path
import subprocess
import tempfile
import unittest

HELPER = Path(__file__).resolve().parents[1] / 'tools/select-ubuntu-mirror.sh'

class MirrorSelection(unittest.TestCase):
    def run_helper(self, mode, success='', invalid='', codename='noble', missing_pocket='', slow='', sample='valid', sample_failure=False):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            mock = root / 'curl'
            mock.write_text('''#!/usr/bin/env python3
import os,sys
from pathlib import Path
from urllib.parse import urlsplit
a=sys.argv[1:]; url=a[-1]
for flag,value in [('--proto','=https'),('--connect-timeout','10'),('--max-time','15'),('--retry','0')]:
 assert a[a.index(flag)+1]==value,(flag,a)
assert all(flag in a for flag in ['--fail','--silent','--show-error','--output'])
assert not any(flag in a for flag in ['--insecure','-k','--location','-L'])
assert url.startswith('https://')
with open(os.environ['CALLS'],'a') as f:f.write(url+'\\n')
target=urlsplit(url)
pocket=target.path.split('/dists/')[1].split('/')[0]
if url.endswith('/Packages.xz'):
 if os.environ['SAMPLE_FAILURE']=='1':sys.exit(28)
 assert a[a.index('--range')+1]=='0-1048575'
 assert a[a.index('--max-filesize')+1]=='1048576'
 assert a[a.index('--write-out')+1]=='%{http_code} %{size_download} %{speed_download}'
 if target.hostname not in os.environ['SUCCESS'].split(','):sys.exit(6)
 sample=os.environ['SAMPLE']
 size=512 if sample=='short' else 1048576
 Path(a[a.index('--output')+1]).write_bytes(b'x'*size)
 code=200 if sample=='ignored-range' else 206
 speed=65536 if target.hostname in os.environ['SLOW'].split(',') else 2097152
 if sample=='boundary':speed=524288
 if sample=='below-boundary':speed=524287
 print(code,size,speed)
 sys.exit(0)
if target.hostname in os.environ['SUCCESS'].split(',') and pocket != os.environ['MISSING_POCKET']:
 body='-----BEGIN PGP SIGNED MESSAGE-----\\nSuite: '+pocket+'\\n'
 Path(a[a.index('--output')+1]).write_text('HTML' if os.environ['INVALID'] else body)
 sys.exit(0)
sys.exit(6)
''')
            mock.chmod(0o755)
            calls = root / 'calls'
            env = dict(os.environ, PATH=str(root)+os.pathsep+os.environ['PATH'],
                       SUCCESS=success, INVALID=invalid, CALLS=str(calls), MISSING_POCKET=missing_pocket, SLOW=slow, SAMPLE=sample, SAMPLE_FAILURE='1' if sample_failure else '0')
            result = subprocess.run(['bash', str(HELPER), mode, codename], env=env,
                                    text=True, capture_output=True, timeout=5)
            return result, calls.read_text().splitlines() if calls.exists() else []

    def test_reachable_archives_remain_available_in_preference_order(self):
        result,calls=self.run_helper('archive','archive.ubuntu.com,mirrors.edge.kernel.org')
        self.assertEqual(result.returncode,0)
        self.assertEqual(result.stdout,
                         'https://archive.ubuntu.com/ubuntu/\tpriority:1\n'
                         'https://mirrors.edge.kernel.org/ubuntu/\tpriority:2\n')
        self.assertIn('https://archive.ubuntu.com/ubuntu/dists/noble-updates/InRelease',calls)

    def test_archive_falls_back_to_regional_if_primary_and_independent_hosts_fail(self):
        result,calls=self.run_helper('archive','us.archive.ubuntu.com')
        self.assertEqual(result.returncode,0)
        self.assertEqual(result.stdout,'https://us.archive.ubuntu.com/ubuntu/\tpriority:3\n')
        self.assertCountEqual(calls,[
            'https://archive.ubuntu.com/ubuntu/dists/noble/InRelease',
            'https://mirrors.edge.kernel.org/ubuntu/dists/noble/InRelease',
            'https://us.archive.ubuntu.com/ubuntu/dists/noble/InRelease',
            'https://us.archive.ubuntu.com/ubuntu/dists/noble-updates/InRelease',
            'https://us.archive.ubuntu.com/ubuntu/dists/noble/main/binary-amd64/Packages.xz',
            'https://mirror.math.princeton.edu/pub/ubuntu/dists/noble/InRelease',
        ])

    def test_security_uses_security_pocket(self):
        result,calls=self.run_helper('security','us.archive.ubuntu.com')
        self.assertEqual(result.returncode,0)
        self.assertEqual(result.stdout,'https://us.archive.ubuntu.com/ubuntu/\tpriority:3\n')
        self.assertEqual(len(calls),6)
        self.assertTrue(all('/dists/noble-security/' in url for url in calls))

    def test_all_fail_without_selected_url(self):
        result,calls=self.run_helper('archive')
        self.assertEqual(result.returncode,1)
        self.assertEqual(result.stdout,'')
        self.assertEqual(len(calls),4)

    def test_only_adds_archives_with_updates_and_retains_an_independent_fallback(self):
        result,calls=self.run_helper('archive','archive.ubuntu.com',missing_pocket='noble-updates')
        self.assertEqual(result.returncode,1)
        self.assertEqual(result.stdout,'')
        self.assertIn('https://archive.ubuntu.com/ubuntu/dists/noble-updates/InRelease',calls)
        for mode,priority in [('archive',4),('security',5)]:
            result,_=self.run_helper(mode,'mirror.math.princeton.edu')
            self.assertEqual(result.returncode,0)
            self.assertEqual(result.stdout,f'https://mirror.math.princeton.edu/pub/ubuntu/\tpriority:{priority}\n')

    def test_html_is_not_an_inrelease(self):
        result,calls=self.run_helper('archive','archive.ubuntu.com','yes')
        self.assertEqual(result.returncode,1)
        self.assertEqual(result.stdout,'')

    def test_reachable_but_slow_mirror_is_excluded_from_apt_fallbacks(self):
        result,calls=self.run_helper('archive','archive.ubuntu.com,us.archive.ubuntu.com',
                                     slow='archive.ubuntu.com')
        self.assertEqual(result.returncode,0)
        self.assertEqual(result.stdout,'https://us.archive.ubuntu.com/ubuntu/\tpriority:3\n')
        self.assertIn('archive.ubuntu.com/ubuntu/dists/noble/main/binary-amd64/Packages.xz',
                      '\n'.join(calls))
        self.assertIn('Rejected slow',result.stderr)

    def test_all_reachable_but_slow_mirrors_fail_closed(self):
        result,_=self.run_helper('archive','archive.ubuntu.com',slow='archive.ubuntu.com')
        self.assertEqual(result.returncode,1)
        self.assertEqual(result.stdout,'')

    def test_short_sample_and_ignored_range_are_rejected(self):
        for sample in ['short','ignored-range']:
            result,_=self.run_helper('archive','archive.ubuntu.com',sample=sample)
            self.assertEqual(result.returncode,1,sample)
            self.assertEqual(result.stdout,'')

    def test_sample_timeout_after_valid_metadata_fails_closed(self):
        result,_=self.run_helper('archive','archive.ubuntu.com',sample_failure=True)
        self.assertEqual(result.returncode,1)
        self.assertEqual(result.stdout,'')

    def test_minimum_throughput_boundary(self):
        result,_=self.run_helper('archive','archive.ubuntu.com',sample='boundary')
        self.assertEqual(result.returncode,0)
        result,_=self.run_helper('archive','archive.ubuntu.com',sample='below-boundary')
        self.assertEqual(result.returncode,1)
        self.assertEqual(result.stdout,'')

    def test_invalid_inputs_never_use_network(self):
        for mode,code in [('other','noble'),('archive','noble/../../')]:
            result,calls=self.run_helper(mode,codename=code)
            self.assertEqual(result.returncode,2)
            self.assertEqual(calls,[])

if __name__=='__main__':unittest.main()
