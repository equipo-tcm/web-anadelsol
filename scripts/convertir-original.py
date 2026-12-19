import json, re, copy
from bs4 import BeautifulSoup
d=json.load(open('extraido.json'))
SLUG={'/':'inicio','/sesiones1-1':'sesiones1-1','/proceso-individual-crisalida':'proceso-individual-crisalida','/acompanamiento-tribu-colmena':'acompanamiento-tribu-colmena','/trabaja-conmigo':'trabaja-conmigo','/aviso-legal':'aviso-legal','/politica-privacidad':'politica-privacidad'}
IMG={
 '/assets/hero-sVypYxSf.jpg':('/img/hero-1264.webp','/img/hero-640.webp 640w, /img/hero-1264.webp 1264w',1264,842,'(min-width: 1024px) 60vw, 100vw',True),
 '/assets/desire-sun-s67yNzQi.png':('/img/acuarela-sol-1277.webp','/img/acuarela-sol-720.webp 720w, /img/acuarela-sol-1277.webp 1277w',1277,1277,'(min-width: 768px) 960px, 92vw',False),
 '/assets/about-DVijfKZD.jpg':('/img/ana-sobre-mi-800.webp','/img/ana-sobre-mi-800.webp 800w, /img/ana-sobre-mi-1600.webp 1600w',1600,1067,'(min-width: 1024px) 50vw, 100vw',False),
 '/media/ana-colmena.webp':('/media/ana-colmena.webp',None,720,1280,None,False),
}
BG={'/assets/crisalida-bg-Bg5sRgmO.png':'/img/crisalida-fondo-1408.webp','/assets/colmena-bg-2HHmsM9N.png':'/img/colmena-fondo-1408.webp'}
menu_html=d['menu_movil']['despues']
mnav=BeautifulSoup(menu_html,'html.parser').find('nav',id='mobile-menu')
cerrar_svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" class="w-6 h-6" data-icono="cerrar" hidden><path d="M6 6l12 12M18 6L6 18"></path></svg>'
ACT_A='relative border-l-2 pl-3 flex flex-col gap-0.5 transition-colors border-[#CBA35C]'
INA_A='relative border-l-2 pl-3 flex flex-col gap-0.5 transition-colors border-transparent hover:border-[#CBA35C]/60'
ACT_S='font-sans text-[0.7rem] tracking-[0.18em] uppercase font-medium text-[#1E3147]'
INA_S='font-sans text-[0.7rem] tracking-[0.18em] uppercase text-[#1E3147]/70 hover:text-[#CBA35C]'
def nav_movil(ruta):
    n=copy.copy(mnav); n['hidden']=''
    for a in n.find_all('a'):
        if a.get('href','').startswith('http'): continue
        sp=a.find('span')
        if a.get('href')==ruta:
            a['class']=ACT_A.split(); a['aria-current']='page'; sp['class']=ACT_S.split()
        else:
            a['class']=INA_A.split(); a.attrs.pop('aria-current',None); sp['class']=INA_S.split()
    return n
informe={}
for ruta,slug in SLUG.items():
    p=d[ruta]; s=BeautifulSoup(p['raiz'],'html.parser')
    notas=[]
    t=s.find(attrs={'aria-label':'Notifications (F8)'})
    if t: t.decompose()
    # menú móvil
    btn=s.find('button',attrs={'aria-controls':'mobile-menu'})
    if btn:
        btn.svg['data-icono']='abrir'
        btn.append(BeautifulSoup(cerrar_svg,'html.parser'))
        btn['data-menu-movil']=''
        btn.parent.insert_after(nav_movil(ruta))
    # acordeones → details
    faqs={f['region']:f['html'] for f in p['faqs']}
    for item in s.select('div[data-orientation="vertical"]:has(> h3 > button[aria-controls])'):
        b=item.h3.button; rid=b['aria-controls']; region=item.find(id=rid)
        det=s.new_tag('details'); det['class']=item.get('class',[])+['faq']
        if rid in p['abiertos']: det['open']=''
        det['name']='faq'  # una abierta cada vez, como el acordeón original
        summ=s.new_tag('summary'); summ['class']=b.get('class',[])
        h3=s.new_tag('h3'); h3['class']=['contents']
        for c in list(b.contents): h3.append(c)
        summ.append(h3)
        det.append(summ)
        cont=s.new_tag('div'); cont['class']=['overflow-hidden','text-sm']
        cont.append(BeautifulSoup(faqs.get(rid) or '','html.parser'))
        det.append(cont)
        item.replace_with(det)
    # imágenes
    for im in s.find_all('img'):
        src=im.get('src')
        if src in IMG:
            nsrc,sset,w,h,sizes,prio=IMG[src]
            im['src']=nsrc
            # Sin width/height en la acuarela: dentro de su contenedor flex cambian el tamaño final (w-[160%])
            if 'acuarela' not in nsrc: im['width']=str(w); im['height']=str(h)
            # La acuarela va sin srcset: con «sizes» cambia su tamaño intrínseco y el w-[160%] del contenedor flex no se cumple
            if sset and 'acuarela' not in nsrc: im['srcset']=sset; im['sizes']=sizes
            im['decoding']='async'
            if prio: im['fetchpriority']='high'
            else: im['loading']='lazy'
        else: notas.append('img sin mapear: '+str(src))
    for el in s.find_all(style=True):
        for k,v in BG.items():
            if k in el['style']: el['style']=el['style'].replace(k,v)
    for v in s.find_all('video'):
        v['poster']='/img/colmena-presentacion-1280.webp'
    # Movimiento: los elementos animados por framer-motion quedan visibles en el HTML y se animan con JS (Base.astro)
    for el in s.find_all(style=True):
        st=el['style']
        if el.name=='img' and 'translateY' in st and 'acuarela' in el.get('src',''):
            del el['style']; el['data-parallax']=''; continue
        if el.name=='header': continue
        limpio=re.sub(r'\s*(opacity|transform):[^;]*;?','',st).strip()
        if limpio!=st:
            el['data-aparece']=''
            if limpio: el['style']=limpio
            else: del el['style']
    # Primera sección (lo que se ve al cargar): sin animación de entrada y con la imagen sin carga diferida (LCP)
    prim=s.find('main').find('section') if s.find('main') else None
    if prim:
        for el in prim.select('[data-aparece]'): del el['data-aparece']
        for im in prim.find_all('img'):
            im.attrs.pop('loading',None); im['fetchpriority']='high'
    # H1 en CRISÁLIDA
    if ruta=='/proceso-individual-crisalida' and not s.find('h1'):
        h2=s.find('h2'); h2.name='h1'; notas.append('H2 CRISÁLIDA → H1')
    # pie: enlace a cookies
    pie=s.find('footer')
    if pie:
        pol=pie.find('a',href='/politica-privacidad')
        if pol:
            c=copy.copy(pol); c['href']='#cookies'; c['data-cookies']=''; c.string='Cookies'
            pol.insert_after(c)
            # Con tres enlaces, en móvil se parten las palabras: se permite una segunda línea, sin partir enlaces
            fila=pol.parent
            fila['class']=[x for x in fila.get('class',[]) if x!='gap-8']+['flex-wrap','justify-center','gap-x-8','gap-y-3']
            for a in fila.find_all('a'): a['class']=a.get('class',[])+['whitespace-nowrap']
    # quitar <main> envoltorio? se mantiene igual
    html=str(s)
    for k,v in BG.items(): html=html.replace(k,v)
    resto=re.findall(r'/(?:assets|media)/[A-Za-z0-9_.-]+',html)
    notas+= [f'ref: {x}' for x in sorted(set(resto))]
    open(f'/home/claude/web-anadelsol/src/paginas/{slug}.html','w').write(html)
    informe[ruta]=notas
print(json.dumps(informe,indent=1,ensure_ascii=False))
