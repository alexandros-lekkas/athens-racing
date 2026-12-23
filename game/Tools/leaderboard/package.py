"""Package the phone/public build for the `vouliagmeni-play` Worker.

  npm run build
  python3 Tools/leaderboard/package.py [page] [package dir]

Defaults: page dist/index.html, package dir .scratch/play-release.
Writes <dir>/assets (play.html with the X player-card tags, play/embed.html,
_headers) and <dir>/wrangler.json. The Worker script is
Tools/leaderboard/worker.js: it runs first only for /play/api/* (the
leaderboard and the performance telemetry, D1 binding DB) and every other
path is a static asset. PERF_SAMPLE=0.25 sends telemetry from a quarter of
page loads (default all).
Set ATHENS_D1_ID for a real database. The default is a local placeholder.
"""
from pathlib import Path
import base64, hashlib, json, os, re, sys

DATABASE = dict(binding='DB', database_name='vouliagmeni-leaderboard',
                database_id=os.getenv('ATHENS_D1_ID', '00000000-0000-0000-0000-000000000000'))
page = Path(sys.argv[1] if len(sys.argv) > 1 else 'dist/index.html')
base = Path(sys.argv[2] if len(sys.argv) > 2 else '.scratch/play-release')
assets = base/'assets/play'
assets.mkdir(parents=True, exist_ok=True)
(assets/'cover.jpg').write_bytes(Path('cover.jpg').read_bytes())
html = page.read_text()
# The page's reporter sends anonymous performance summaries to /play/api/perf
# (Tools/leaderboard/perf.js) instead of /log. PERF_SAMPLE (0 to 1, default 1)
# is the share of page loads that send anything.
sample = float(os.environ.get('PERF_SAMPLE', '1'))
assert 0 <= sample <= 1
assert html.count("const perfUrl='',perfSample=1;") == 1
html = html.replace("const perfUrl='',perfSample=1;", f"const perfUrl='/play/api/perf',perfSample={sample:g};")
# Keep the standalone build intact. Both hosted entry points share these
# immutable files, so a menu change does not invalidate the course or models.
static = assets/'static'
static.mkdir(exist_ok=True)
generated = set()

def resource(name, content, ext):
    digest = hashlib.sha256(content).hexdigest()[:24]
    path = static/f'{name}-{digest}.{ext}'
    generated.add(path)
    if not path.exists():
        path.write_bytes(content)
    return '/play/static/'+path.name

def binary(match):
    name, data = match.groups()
    url = resource(name, base64.b64decode(data, validate=True), 'bin')
    return f'<script type="application/octet-stream" id="{name}" data-src="{url}"></script>'

def script(match):
    code = match.group(1)
    name = 'sound' if code.startswith('window.engineLoops=') else 'course' if code.startswith('window.course=') else 'app'
    url = resource(name, code.encode(), 'js')
    # The engine loops are not needed to start building the world: they load beside the game,
    # and Tools/play.js waits for them where it makes the motor.
    if name == 'sound':
        return ('<script>window.soundLoaded=new Promise(done=>{const s=document.createElement("script");s.onload=s.onerror=done;'
                f's.src="{url}";document.head.append(s);}});</script>')
    return f'<script src="{url}"></script>'

html = re.sub(r'<script type="application/octet-stream" id="([\w-]+)">([^<]+)</script>', binary, html)
html = re.sub(r'<script>((?:window.engineLoops=|window.course=).*?)</script>', script, html, flags=re.S)
html = re.sub(r'<script id="race-app">(.*?)</script>', script, html, flags=re.S)
# The loading screen's picture (Tools/site/start/): wide, or tall for an upright phone, each in two sizes.
# The page names it first of all, so it arrives before the game.
def picture(name):
    return resource(name, Path(f'Tools/site/start/{name}.webp').read_bytes(), 'webp')

shot = ('<picture class="shot"><source media="(orientation:portrait)" sizes="100vw" '
        f'srcset="{picture("tall-720")} 720w, {picture("tall-1200")} 1200w">'
        '<img alt="" fetchpriority="high" onerror="this.remove()" sizes="max(100vw,178vh)" '
        f'srcset="{picture("wide-1280")} 1280w, {picture("wide-2400")} 2400w" src="{picture("wide-1280")}"></picture>')
assert html.count('<!--start-picture-->') == 1
html = html.replace('<!--start-picture-->', shot)
# The world build starts from the road and the ground: fetch those two while the game's script
# still loads, at low priority so they never hold it up. Tools/play.js (early) takes the bytes, and
# fetches as usual if this failed. With a service worker in charge the files are already on disk.
first = [re.search(rf'id="{name}" data-src="([^"]+)"', html)[1] for name in ('model-0', 'late-Terrain')]
start = ('<script>if(!navigator.serviceWorker?.controller){window.early={};for(const u of '+json.dumps(first)+')'
         'early[new URL(u,location.href).href]=fetch(u,{priority:"low"}).then(r=>r.ok?r.arrayBuffer():null,()=>null).catch(()=>null);}</script>')
assert html.count('<body>') == 1
html = html.replace('<body>', '<body>'+start, 1)
for old in static.iterdir():
    if old not in generated and re.fullmatch(r'[\w-]+-[a-f0-9]{24}\.(bin|js|webp)', old.name):
        old.unlink()

notices = '\n'.join(f.read_text() for f in [Path('node_modules/meshoptimizer/LICENSE.md'), *Path('Tools/fonts').glob('*OFL.txt')])
assert '-->' not in notices
# Mobile lane: the web app manifest, icons, robots.txt and each page's
# title and metadata come from Tools/leaderboard/site.py (loaded by path: `import site` is
# Python's own module). Without it the pages keep the tags below.
site_py = Path('Tools/leaderboard/site.py')
site = None
if site_py.exists():
    import importlib.util
    spec = importlib.util.spec_from_file_location('athens_site', site_py)
    site = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(site)
    site.write_site(base/'assets')
    assert html.count('<title>Vouliagmeni</title>') == 1
    html = html.replace('<title>Vouliagmeni</title>', '<title>Athens Racing · Vouliagmeni</title>')
# The tags go before the first style of all, the loading screen's.
HEAD = '<style id="boot-css">'
assert html.count(HEAD) == 1
embed = html if site is None else html.replace(HEAD, site.head_tags('embed')+HEAD, 1)
(assets/'embed.html').write_text(embed+'\n<!--\n'+notices+'\n-->')
url = 'https://athensracing.com/play'
title = 'Athens Racing · Vouliagmeni'
desc = 'Race 10.3 km along the Athens coast. Play in your browser with touch controls or a keyboard.'
meta = {'twitter:card': 'player', 'twitter:site': '@aflekkas_', 'twitter:title': title, 'twitter:description': desc, 'twitter:image': url+'/cover.jpg', 'twitter:player': url+'/embed', 'twitter:player:width': '800', 'twitter:player:height': '450', 'og:title': title, 'og:type': 'website', 'og:url': url, 'og:image': url+'/cover.jpg', 'og:description': desc}
tags = ''.join('<meta '+('property' if k.startswith('og:') else 'name')+f'="{k}" content="{v}">\n' for k, v in meta.items())
if site is not None:
    tags = site.head_tags('play')
(base/'assets/play.html').write_text(html.replace(HEAD, tags+HEAD, 1)+'\n<!--\n'+notices+'\n-->')
# Mobile lane: the service worker (Tools/site/sw.js) at the root, so it can serve /play and
# /play/embed. It and the game pages are revalidated on every load so a new release reaches them at once.
(base/'assets/sw.js').write_text(Path('Tools/site/sw.js').read_text())
(base/'assets/_headers').write_text("""/sw.js
  Cache-Control: no-cache
/play/static/*
  Cache-Control: public, max-age=31536000, immutable
/play
  Cache-Control: no-cache
  Referrer-Policy: no-referrer
  Content-Security-Policy: frame-ancestors 'none'
/play/embed
  Cache-Control: no-cache
  Content-Security-Policy: frame-ancestors 'self' https://x.com https://*.x.com https://twitter.com https://*.twitter.com; connect-src 'self' data: blob:
  Referrer-Policy: no-referrer
"""+(site.HEADERS if site is not None else ''))
worker = os.path.relpath(Path('Tools/leaderboard/worker.js').resolve(), base.resolve())
config = dict(name='vouliagmeni-play', compatibility_date='2026-12-01',
              workers_dev=False, preview_urls=False, main=worker,
              assets=dict(directory='./assets', binding='ASSETS', html_handling='drop-trailing-slash', run_worker_first=['/play/api/*']),
              durable_objects=dict(bindings=[dict(name='ROOMS', class_name='RoomDirectory')]),
              migrations=[dict(tag='rooms-v1', new_sqlite_classes=['RoomDirectory'])],
              d1_databases=[DATABASE],
              routes=[dict(pattern=host, custom_domain=True) for host in ('athensracing.com', 'www.athensracing.com')])
(base/'wrangler.json').write_text(json.dumps(config))
