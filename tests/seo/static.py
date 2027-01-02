from pathlib import Path
from html.parser import HTMLParser
import xml.etree.ElementTree as ET
import json
BASE='https://veganfarmhealth.github.io/health/'
PUBLIC={'index.html','emergency.html','healthcare-network.html','pricing.html'}
class Head(HTMLParser):
    def __init__(self):
        super().__init__(); self.meta={}; self.canonical=[]; self.ld=[]; self.in_ld=False
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='meta': self.meta.setdefault(a.get('name',a.get('property')),[]).append(a.get('content',''))
        if tag=='link' and a.get('rel')=='canonical': self.canonical.append(a.get('href'))
        if tag=='script' and a.get('type')=='application/ld+json': self.in_ld=True
    def handle_endtag(self,tag):
        if tag=='script': self.in_ld=False
    def handle_data(self,data):
        if self.in_ld: self.ld.append(json.loads(data))
pages=list(Path('.').glob('*.html'))
for p in pages:
    h=Head(); s=p.read_text(); h.feed(s)
    robots=h.meta.get('robots',[])
    assert len(robots)==1,(p,robots)
    if p.name in PUBLIC:
        url=BASE+('' if p.name=='index.html' else p.name)
        assert robots==['index, follow'],p
        assert h.canonical==[url],p
        assert h.meta['og:url']==[url] and h.meta['description'] and h.ld,p
        assert 'assets/auth-guard.js' not in s,p
        assert 'founder' not in json.dumps(h.ld).lower(),p
    else:
        assert 'noindex' in robots[0],p
root=ET.parse('sitemap.xml').getroot()
assert root.tag=='{http://www.sitemaps.org/schemas/sitemap/0.9}urlset'
urls=[x.text for x in root.findall('.//{*}loc')]
assert sorted(urls)==sorted(BASE+('' if p=='index.html' else p) for p in PUBLIC)
assert 'Sitemap: '+BASE+'sitemap.xml' in Path('robots.txt').read_text()
print(f'SEO static checks passed: {len(pages)} HTML routes, {len(urls)} sitemap URLs')
