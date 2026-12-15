"""The athensracing.com landing page, web app manifest, icons and shared head tags.

  python3 Tools/leaderboard/site.py <assets dir>     write the site files there
  python3 Tools/leaderboard/site.py --head <kind>    print head_tags(kind)

Import it by path (importlib.util.spec_from_file_location): the name `site`
is the standard library's, which Python has already imported at startup.
Standard library only; every path is relative to this file.
"""
from pathlib import Path
from html import escape
import base64, json, re, sys

TOOLS = Path(__file__).resolve().parent.parent
SITE = TOOLS/'site'
FONTS = TOOLS/'fonts'
ORIGIN = 'https://athensracing.com'
DESCRIPTION = 'Race 10.3 km of real Athens coast road, Vouliagmeni to Lomvarda, against ghosts. Plays in the browser with touch, keyboard or a gamepad.'
IMAGE = dict(url=ORIGIN+'/play/cover.jpg', width='1200', height='676',
             alt='A black BMW Z4 M40i at the start of the coast road at Vouliagmeni')
PAGES = {
    'landing': dict(title='Athens Racing', url=ORIGIN+'/'),
    'play': dict(title='Athens Racing · Vouliagmeni', url=ORIGIN+'/play'),
    'embed': dict(title='Athens Racing · Vouliagmeni', url=ORIGIN+'/play'),
}
ICONS = ('icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png')
ROBOTS = 'User-agent: *\nDisallow: /play/api/\n'
HEADERS = """/
  Cache-Control: public, max-age=300, must-revalidate
/manifest.webmanifest
  Content-Type: application/manifest+json
  Cache-Control: public, max-age=3600
/favicon.svg
  Cache-Control: public, max-age=3600
/icons/*
  Cache-Control: public, max-age=3600
"""


def head_tags(kind):
    """Description, canonical, colours, icons, manifest, app-capable, Open Graph and Twitter tags."""
    page = PAGES[kind]
    title, url = page['title'], page['url']
    meta = [('name', 'description', DESCRIPTION),
            ('name', 'theme-color', '#070b11'),
            ('name', 'color-scheme', 'dark'),
            ('name', 'mobile-web-app-capable', 'yes'),
            ('name', 'apple-mobile-web-app-capable', 'yes'),
            ('name', 'apple-mobile-web-app-status-bar-style', 'black-translucent'),
            ('name', 'apple-mobile-web-app-title', 'Athens Racing'),
            ('property', 'og:site_name', 'Athens Racing'),
            ('property', 'og:title', title),
            ('property', 'og:description', DESCRIPTION),
            ('property', 'og:type', 'website'),
            ('property', 'og:url', url),
            ('property', 'og:image', IMAGE['url']),
            ('property', 'og:image:width', IMAGE['width']),
            ('property', 'og:image:height', IMAGE['height']),
            ('property', 'og:image:alt', IMAGE['alt'])]
    if kind == 'play':
        # What package.py has always set for /play: X's player card plays the embed inline.
        meta += [('name', 'twitter:card', 'player'),
                 ('name', 'twitter:player', ORIGIN+'/play/embed'),
                 ('name', 'twitter:player:width', '800'),
                 ('name', 'twitter:player:height', '450')]
    else:
        meta += [('name', 'twitter:card', 'summary_large_image')]
    meta += [('name', 'twitter:site', '@aflekkas_'),
             ('name', 'twitter:title', title),
             ('name', 'twitter:description', DESCRIPTION),
             ('name', 'twitter:image', IMAGE['url']),
             ('name', 'twitter:image:alt', IMAGE['alt'])]
    links = [('canonical', url, ''),
             ('icon', '/favicon.svg', ' type="image/svg+xml"'),
             ('apple-touch-icon', '/icons/apple-touch-icon.png', ''),
             ('manifest', '/manifest.webmanifest', '')]
    out = [f'<link rel="{rel}" href="{escape(href)}"{extra}>' for rel, href, extra in links]
    out += [f'<meta {attr}="{key}" content="{escape(value)}">' for attr, key, value in meta]
    return '\n'.join(out)+'\n'


def _font(match):
    path = FONTS/match.group(1)
    data = base64.b64encode(path.read_bytes()).decode()
    return f'url(data:font/woff2;base64,{data})'


def landing_html():
    """landing.html with its fonts inlined and the landing head tags in place of <!--head-->."""
    html = (SITE/'landing.html').read_text(encoding='utf-8')
    assert html.count('<!--head-->') == 1
    html = html.replace('<!--head-->', head_tags('landing').rstrip('\n'))
    html, fonts = re.subn(r'url\("\.\./fonts/([\w-]+\.woff2)"\)', _font, html)
    assert fonts and '../fonts/' not in html
    return html


def write_site(assets_dir: Path) -> list[Path]:
    """Write index.html, manifest.webmanifest, favicon.svg, icons/* and robots.txt into assets_dir.

    Idempotent (unchanged files are not rewritten). Never touches play.html, play/ or _headers.
    Returns every path it manages."""
    assets_dir = Path(assets_dir)
    manifest = (SITE/'manifest.webmanifest').read_text(encoding='utf-8')
    json.loads(manifest)
    files = {'index.html': landing_html().encode(),
             'manifest.webmanifest': manifest.encode(),
             'favicon.svg': (SITE/'icons/favicon.svg').read_bytes(),
             'robots.txt': ROBOTS.encode()}
    files.update({f'icons/{name}': (SITE/'icons'/name).read_bytes() for name in ICONS})
    written = []
    for name, data in files.items():
        path = assets_dir/name
        path.parent.mkdir(parents=True, exist_ok=True)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
        written.append(path)
    return written


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == '--head':
        sys.stdout.write(head_tags(sys.argv[2]))
    elif len(sys.argv) == 2:
        for path in write_site(Path(sys.argv[1])):
            print(path)
    else:
        sys.exit(__doc__)
