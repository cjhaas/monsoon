import json, math, random
import numpy as np, cairocffi as cairo, cv2
from shapely.geometry import shape, box, Point, LineString, Polygon
from shapely.ops import unary_union
from shapely.prepared import prep
from PIL import Image, ImageDraw, ImageFont

FD = 'node_modules/@fontsource/eb-garamond/files/'
def font(w, sz, it=False):
    return ImageFont.truetype(f"{FD}eb-garamond-latin-{w}-{'italic' if it else 'normal'}.woff", sz)

INK=(30,26,23); PAPER=(242,230,204); LANDC=(234,217,176); DEEP=(35,64,127); SHAL=(58,98,160); WAVE=(104,140,200)
VERM=(200,50,30); GOLD=(201,152,46); GREEN=(47,125,91); GREEND=(30,90,64); PLATE=(251,245,230); HULL=(122,82,48)
OCHRE=(170,120,62); WHITE=(250,247,238); LAPIS=(31,63,143)
def c(col, a=1.0): return (col[0]/255, col[1]/255, col[2]/255, a)

def polys(g):
    if g.is_empty: return []
    if g.geom_type == 'Polygon': return [g]
    if hasattr(g, 'geoms'): return [p for q in g.geoms for p in polys(q)]
    return []
def lines(g):
    if g.is_empty: return []
    if g.geom_type in ('LineString', 'LinearRing'): return [g]
    if hasattr(g, 'geoms'): return [l for q in g.geoms for l in lines(q)]
    return []

RANGES = [
 [(73.6,20.5),(73.9,17),(74.9,14),(76.2,11.2),(77.2,8.8)],            # Western Ghats
 [(49.5,30.5),(52.5,29),(55,28),(57.2,27.6)],                          # Zagros
 [(58.5,26.4),(61,26.2),(64,26.3)],                                    # Makran
 [(56.3,25.4),(57.3,23.9),(58.8,22.9)],                                # Hajar
 [(43.6,18),(44.0,15.5),(44.4,13.8)],                                  # Yemen
 [(47,15.2),(50,16),(53.5,17.3)],                                      # Hadhramaut
 [(38.2,14.5),(39.2,11),(38.6,8),(37.6,5.5)],                          # Ethiopia
 [(36.2,1.5),(36.4,-2.5),(35.4,-6),(35.2,-9.5)],                       # East African highlands
 [(44,10.3),(46.5,10.7),(49,11.1)],                                    # northern Somalia
 [(80.75,7.5),(80.8,6.9)],                                             # Ceylon
 [(67.4,30.5),(67.1,27.5)],                                            # Sulaiman
 [(78.8,14.5),(80.5,16.5),(83,18.6),(85,20.6)],                        # Eastern Ghats
 [(93.4,22.5),(94.2,19)],                                              # Arakan
 [(98.6,17),(98.9,13),(99.3,10),(100.9,6.5),(101.8,4.2)],              # Malay spine
 [(95.9,4.9),(98.3,2.3),(100.4,-0.4),(102,-3)],                        # Sumatra
]
DESERTS = [((44,17.5,56,25.5),170), ((42,3,49,9.5),60), ((31,12,36.5,24),90), ((69,24.5,73,28.5),36), ((52,27.5,66,30.5),50), ((40,-3,42,2),20)]
GREENS  = [(72.7,7.9,78,20.5), (38.3,-11.5,42.5,1.2), (79.5,5.8,82,9.9), (86,15,98.5,24.5), (95,-6,104.5,9), (79,8,80.6,15), (43,-2.5,48,4)]

def render(out, res, lon0, lat_top, ppd, g, ports, ship, dest, winds, closed, sea_names, compass=None, W=1920, H=1080):
    random.seed(11)
    lon1 = lon0 + W/ppd; lat_bot = lat_top - H/ppd
    X = lambda lon: (lon-lon0)*ppd
    Y = lambda lat: (lat_top-lat)*ppd
    gj = json.load(open(f'land-{res}.geojson'))
    feats = gj['features'] if 'features' in gj else [gj]
    view = box(lon0-2, lat_bot-2, lon1+2, lat_top+2)
    parts = []
    for f in feats:
        for p in polys(shape(f['geometry'])):
            if p.intersects(view):
                q = p if p.is_valid else p.buffer(0)
                parts.append(q.intersection(view))
    allp = polys(unary_union(parts))
    thr = (25/ppd)**2
    small = [p for p in allp if p.area < thr]
    land = unary_union([p for p in allp if p.area >= thr]).simplify(0.3/ppd)
    mainland = max(polys(land), key=lambda p: p.area)
    px = lambda d: d/ppd   # pixels -> degrees

    surf = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
    ctx = cairo.Context(surf)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND); ctx.set_line_cap(cairo.LINE_CAP_ROUND)

    def path_ring(coords):
        ctx.move_to(X(coords[0][0]), Y(coords[0][1]))
        for lo, la in coords[1:]: ctx.line_to(X(lo), Y(la))
    def path_geom(geom):
        for p in polys(geom):
            for ring in [p.exterior] + list(p.interiors):
                path_ring(list(ring.coords)); ctx.close_path()

    # sea
    ctx.set_source_rgba(*c(DEEP)); ctx.paint()
    ctx.set_source_rgba(*c(SHAL)); path_geom(land.buffer(px(30*g))); ctx.fill()
    for p in small:
        path_geom(p.buffer(px(9*g)))
    ctx.fill()
    # wave marks
    sp, r, step = 17*g, 7*g, 31*g
    ctx.set_source_rgba(*c(WAVE, 0.75)); ctx.set_line_width(1.25*g**0.5)
    y, row = sp/2, 0
    while y < H+sp:
        x = -(row % 2)*step/2
        while x < W+step:
            ctx.new_sub_path()
            ctx.arc(x+random.uniform(-2.5,2.5)*g, y+random.uniform(-1.5,1.5)*g + r*0.6, r, math.pi*1.2, math.pi*1.8)
            x += step
        y += sp; row += 1
    ctx.stroke()
    # water lines hugging the coast
    for k, a in ((1, .55), (2, .36), (3, .2)):
        ctx.set_source_rgba(*c(PLATE, a)); ctx.set_line_width(1.1*g**0.5)
        for l in lines(land.buffer(px(7*g*k)).boundary):
            path_ring(list(l.coords))
        ctx.stroke()
    # land
    ctx.set_source_rgba(*c(LANDC)); path_geom(land); ctx.fill()
    ctx.save(); path_geom(land); ctx.clip()
    ctx.set_source_rgba(*c(OCHRE, 0.22)); ctx.set_line_width(20*g); path_geom(land); ctx.stroke()
    ctx.set_source_rgba(*c(OCHRE, 0.18)); ctx.set_line_width(8*g); path_geom(land); ctx.stroke()
    ctx.restore()

    for p in small:
        path_geom(p.buffer(px(1.3*g**0.5)))
    ctx.set_source_rgba(*c(LANDC)); ctx.fill_preserve(); ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.0*g**0.5); ctx.stroke()
    inner = prep(land.buffer(-px(14*g)))
    # dune marks
    ctx.set_source_rgba(*c(INK, 0.32)); ctx.set_line_width(1.0*g**0.5)
    for (a, b, cc, d), n in DESERTS:
        for _ in range(int(n*(g**1.5))):
            lo, la = random.uniform(a, cc), random.uniform(b, d)
            if lon0 < lo < lon1 and lat_bot < la < lat_top and inner.contains(Point(lo, la)):
                rr = random.uniform(3, 5)*g
                ctx.new_sub_path(); ctx.arc(X(lo), Y(la)-rr, rr, math.pi*0.2, math.pi*0.8)
    ctx.stroke()

    glyphs = []   # (y, kind, x, size)
    # mountains
    md = 0.62/g**1.15
    for rg in RANGES:
        ln = LineString(rg); n = max(1, int(ln.length/md))
        for i in range(n+1):
            p = ln.interpolate(i/n, normalized=True)
            for rowk in range(2 if ln.length > 2 else 1):
                lo = p.x + random.uniform(-0.36, 0.36)/g**0.6 + rowk*0.34/g**0.8
                la = p.y + random.uniform(-0.3, 0.3)/g**0.6 - rowk*0.2/g**0.8
                if lon0-0.5 < lo < lon1+0.5 and lat_bot-0.5 < la < lat_top+0.5 and inner.contains(Point(lo, la)):
                    glyphs.append((Y(la), 'm', X(lo), random.uniform(6.5, 9.5)*g))
    # greenery near the wetter coasts
    k = 1/g**0.35
    bands = [(prep(land.difference(land.buffer(-0.35*k))), 1.0), (prep(land.difference(land.buffer(-0.75*k))), 0.4), (prep(land.difference(land.buffer(-1.3*k))), 0.12)]
    def green_ok(pt):
        for b, prob in bands:
            if b.contains(pt): return random.random() < prob
        return False
    for (a, b, cc, d) in GREENS:
        area = max(0.0, (min(cc, lon1)-max(a, lon0))) * max(0.0, (min(d, lat_top)-max(b, lat_bot)))
        for _ in range(int(area*11*g**1.6)):
            lo, la = random.uniform(max(a, lon0), min(cc, lon1)), random.uniform(max(b, lat_bot), min(d, lat_top))
            pt = Point(lo, la)
            if inner.contains(pt) and green_ok(pt):
                glyphs.append((Y(la), 't', X(lo), random.uniform(4.2, 5.6)*g))
    town_pts = [(X(p[0]), Y(p[1])) for p in ports]
    def near_town(x, y, rad): return any((x-tx)**2 + (y-ty)**2 < rad*rad for tx, ty in town_pts)
    glyphs = [gl for gl in glyphs if not near_town(gl[2], gl[0], 22*g)]
    glyphs.sort()
    for y, kind, x, s in glyphs:
        if kind == 'm':
            def body():
                ctx.move_to(x-s, y); ctx.curve_to(x-0.62*s, y-0.45*s, x-0.32*s, y-1.15*s, x-0.05*s, y-1.38*s)
                ctx.curve_to(x+0.22*s, y-1.1*s, x+0.68*s, y-0.42*s, x+s, y)
            body(); ctx.close_path(); ctx.set_source_rgba(*c(LANDC)); ctx.fill()
            body(); ctx.close_path(); ctx.set_source_rgba(*c(OCHRE, 0.28)); ctx.fill()
            ctx.move_to(x-0.05*s, y-1.38*s); ctx.curve_to(x+0.22*s, y-1.1*s, x+0.68*s, y-0.42*s, x+s, y)
            ctx.line_to(x+0.28*s, y); ctx.curve_to(x+0.18*s, y-0.4*s, x+0.1*s, y-0.85*s, x-0.05*s, y-1.38*s); ctx.close_path()
            ctx.set_source_rgba(*c(OCHRE, 0.8)); ctx.fill()
            body(); ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.15*g**0.5); ctx.stroke()
            ctx.move_to(x-0.05*s, y-1.38*s); ctx.curve_to(x+0.1*s, y-0.85*s, x+0.18*s, y-0.4*s, x+0.28*s, y-0.08*s); ctx.set_line_width(0.8*g**0.5); ctx.stroke()
        else:
            ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.0*g**0.5)
            ctx.move_to(x, y); ctx.curve_to(x+0.1*s, y-0.5*s, x+0.25*s, y-0.9*s, x+0.2*s, y-1.3*s); ctx.stroke()
            tx, ty = x+0.2*s, y-1.3*s
            ctx.set_line_width(1.5*g**0.6)
            for ang in (-2.7, -2.1, -1.4, -0.7, -0.2, 0.35, 2.8):
                ctx.set_source_rgba(*c(GREEN if ang not in (-1.4, 0.35) else GREEND))
                ex, ey = tx+math.cos(ang)*0.95*s, ty+math.sin(ang)*0.6*s
                ctx.move_to(tx, ty); ctx.curve_to(tx+math.cos(ang)*0.5*s, ty+math.sin(ang)*0.6*s-0.35*s, ex, ey-0.25*s, ex, ey+0.1*s); ctx.stroke()

    # ink coastline
    ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.55*g**0.55); path_geom(land); ctx.stroke()

    # closed coast: a red dashed line offshore
    if closed:
        poly, dist, _ = closed
        ring = mainland.simplify(0.25/g).buffer(dist).boundary.intersection(Polygon(poly))
        ctx.set_source_rgba(*c(VERM)); ctx.set_line_width(2.6*g**0.5); ctx.set_dash([9*g**0.7, 6*g**0.7])
        for l in lines(ring):
            if l.length > 0.4/g: path_ring(list(l.coords))
        ctx.stroke(); ctx.set_dash([])

    # wind marks
    ux, uy = 0.82, -0.57
    for lo, la in winds:
        x, y = X(lo), Y(la); L = 30*g**0.8
        ctx.set_source_rgba(*c(PLATE, 0.95)); ctx.set_line_width(1.6*g**0.5)
        for k in (-1, 0, 1):
            ox, oy = -uy*k*5.5*g**0.7, ux*k*5.5*g**0.7
            sx, sy = x+ox - (0 if k == 0 else ux*6*g**0.7), y+oy - (0 if k == 0 else uy*6*g**0.7)
            ll = L if k == 0 else L*0.62
            ctx.move_to(sx, sy); ctx.curve_to(sx+ux*ll*0.4-uy*3, sy+uy*ll*0.4+ux*3, sx+ux*ll*0.7, sy+uy*ll*0.7, sx+ux*ll, sy+uy*ll)
        ctx.stroke()
        hx, hy = x+ux*L, y+uy*L
        ctx.move_to(hx+ux*7*g**0.7, hy+uy*7*g**0.7); ctx.line_to(hx-uy*4*g**0.7, hy+ux*4*g**0.7); ctx.line_to(hx+uy*4*g**0.7, hy-ux*4*g**0.7); ctx.close_path(); ctx.fill()

    # course and ship
    sx, sy = X(ship[0]), Y(ship[1]); dx, dy = X(dest[0]), Y(dest[1])
    ctx.set_source_rgba(*c(PLATE)); ctx.set_line_width(1.8*g**0.5); ctx.set_dash([7*g**0.7, 6*g**0.7])
    ctx.move_to(sx, sy); ctx.line_to(dx, dy); ctx.stroke(); ctx.set_dash([])
    s = 10.5*g**0.9
    ctx.set_source_rgba(*c(PLATE, 0.8)); ctx.set_line_width(1.2*g**0.5)
    for k in (1, 2, 3):
        ctx.move_to(sx-1.3*s-k*0.9*s, sy+0.35*s+(k % 2)*0.2*s); ctx.rel_line_to(-0.6*s, 0)
    ctx.stroke()
    ctx.move_to(sx-1.35*s, sy-0.1*s); ctx.curve_to(sx-0.9*s, sy+0.75*s, sx+0.9*s, sy+0.75*s, sx+1.5*s, sy-0.25*s); ctx.close_path()
    ctx.set_source_rgba(*c(HULL)); ctx.fill_preserve(); ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.3*g**0.5); ctx.stroke()
    ctx.move_to(sx+0.05*s, sy-0.1*s); ctx.line_to(sx+0.05*s, sy-1.75*s); ctx.stroke()
    ctx.move_to(sx-1.15*s, sy-0.45*s); ctx.curve_to(sx-0.5*s, sy-1.2*s, sx-0.1*s, sy-1.7*s, sx+0.25*s, sy-1.95*s)
    ctx.curve_to(sx+0.7*s, sy-1.3*s, sx+1.0*s, sy-0.8*s, sx+1.1*s, sy-0.4*s); ctx.close_path()
    ctx.set_source_rgba(*c(WHITE)); ctx.fill_preserve(); ctx.set_source_rgba(*c(INK)); ctx.stroke()
    ctx.move_to(sx+0.25*s, sy-1.95*s); ctx.rel_line_to(0.55*s, -0.1*s); ctx.rel_line_to(-0.5*s, 0.3*s); ctx.close_path()
    ctx.set_source_rgba(*c(VERM)); ctx.fill()

    # towns
    for lo, la, name, side, big in ports:
        x, y = X(lo), Y(la); s = (7.5 if big else 5.5)*g**0.9
        ctx.set_line_width(1.15*g**0.5)
        def house(hx, hy, hw, hh):
            ctx.rectangle(hx, hy-hh, hw, hh); ctx.set_source_rgba(*c(WHITE)); ctx.fill_preserve(); ctx.set_source_rgba(*c(INK)); ctx.stroke()
            ctx.rectangle(hx+hw*0.38, hy-hh*0.5, hw*0.24, hh*0.5); ctx.set_source_rgba(*c(INK)); ctx.fill()
        house(x-1.6*s, y, 1.1*s, 1.0*s)
        house(x+0.55*s, y, 1.05*s, 0.85*s)
        house(x-0.6*s, y, 1.25*s, 1.45*s)
        ctx.arc(x+0.02*s, y-1.45*s, 0.52*s, math.pi, 2*math.pi); ctx.close_path()
        ctx.set_source_rgba(*c(VERM if big else LAPIS)); ctx.fill_preserve(); ctx.set_source_rgba(*c(INK)); ctx.stroke()
        ctx.move_to(x-1.9*s, y); ctx.line_to(x+1.9*s, y); ctx.set_source_rgba(*c(INK)); ctx.stroke()

    # compass rose
    if compass:
        cx, cy, R = X(compass[0]), Y(compass[1]), compass[2]
        ctx.set_source_rgba(*c(PLATE, 0.9)); ctx.set_line_width(1.4); ctx.arc(cx, cy, R*0.78, 0, 2*math.pi); ctx.stroke()
        ctx.arc(cx, cy, R*0.72, 0, 2*math.pi); ctx.stroke()
        for i in range(8):
            ang = i*math.pi/4 - math.pi/2; ln = R if i % 2 == 0 else R*0.6; wd = R*0.16 if i % 2 == 0 else R*0.11
            tipx, tipy = cx+math.cos(ang)*ln, cy+math.sin(ang)*ln
            for sgn, col in ((1, GOLD if i % 2 == 0 else VERM), (-1, PLATE)):
                ctx.move_to(cx, cy); ctx.line_to(cx+math.cos(ang+sgn*math.pi/2)*wd, cy+math.sin(ang+sgn*math.pi/2)*wd); ctx.line_to(tipx, tipy); ctx.close_path()
                ctx.set_source_rgba(*c(col)); ctx.fill_preserve(); ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.0); ctx.stroke()

    # ruled border
    ctx.set_source_rgba(*c(PAPER)); ctx.set_line_width(22); ctx.rectangle(0, 0, W, H); ctx.stroke()
    ctx.set_source_rgba(*c(GOLD)); ctx.set_line_width(4); ctx.rectangle(14, 14, W-28, H-28); ctx.stroke()
    ctx.set_source_rgba(*c(VERM)); ctx.set_line_width(1.6); ctx.rectangle(20.5, 20.5, W-41, H-41); ctx.stroke()
    ctx.set_source_rgba(*c(INK)); ctx.set_line_width(1.0); ctx.rectangle(11.5, 11.5, W-23, H-23); ctx.stroke()

    # to pixels, add paper grain
    buf = np.frombuffer(surf.get_data(), np.uint8).reshape(H, W, 4)[:, :, :3].copy()   # BGR
    rng = np.random.default_rng(3)
    fine = rng.integers(0, 15, (H, W, 1), dtype=np.uint8)
    blot = cv2.resize(cv2.GaussianBlur(rng.integers(0, 255, (H//24, W//24), dtype=np.uint8), (0, 0), 2), (W, H), interpolation=cv2.INTER_CUBIC)
    blot = cv2.convertScaleAbs(blot, alpha=0.11)[:, :, None]
    buf = cv2.subtract(buf, cv2.merge([fine[:, :, 0]]*3))
    buf = cv2.subtract(cv2.add(buf, 14), cv2.merge([blot[:, :, 0]]*3))
    im = Image.fromarray(cv2.cvtColor(buf, cv2.COLOR_BGR2RGB)); d = ImageDraw.Draw(im)

    def banner(cx, cy, text, f, anchor='c'):
        l, t, r_, b = f.getbbox(text); w, h = r_-l, f.size
        pw, ph = w+int(f.size*0.7), int(h*1.28)
        x0 = cx-pw/2 if anchor == 'c' else (cx if anchor == 'l' else cx-pw); y0 = cy-ph/2
        d.rectangle([x0, y0, x0+pw, y0+ph], fill=PLATE, outline=VERM, width=max(1, f.size//14))
        d.text((x0+pw/2, y0+ph/2-f.size*0.06), text, font=f, fill=INK, anchor='mm')
    fp = font(600, int(21*g**0.45)); fs = font(500, int(30*g**0.5), it=True)
    for lo, la, name, side, big in ports:
        x, y = X(lo), Y(la); s = (7.5 if big else 5.5)*g**0.9; off = 2.3*s
        if side == 'r': banner(x+off, y-0.7*s, name, fp, 'l')
        elif side == 'l': banner(x-off, y-0.7*s, name, fp, 'r')
        elif side == 't': banner(x, y-2.6*s-fp.size*0.6, name, fp)
        else: banner(x, y+fp.size*0.95, name, fp)
    banner(sx, sy-2.3*10.5*g**0.9-fp.size*0.55, 'Your ship', fp)
    if closed: banner(X(closed[2][0]), Y(closed[2][1]), 'Coast closed by the monsoon', fp)
    for lo, la, text in sea_names:
        x = X(lo); y = Y(la)
        for ch in text:
            d.text((x, y), ch, font=fs, fill=PLATE, anchor='ls'); x += fs.getlength(ch) + fs.size*0.16
    im.save(out, quality=90)
    print(out, im.size)

P = lambda *a: a
whole_ports = [P(39.52,-8.96,'Kilwa','l',True), P(39.67,-4.05,'Mombasa','l',True), P(45.34,2.04,'Mogadishu','l',True), P(45.03,12.79,'Aden','t',True),
               P(58.59,23.61,'Muscat','l',True), P(56.45,27.1,'Hormuz','t',True), P(72.62,22.31,'Cambay','r',True), P(73.83,15.49,'Goa','r',True),
               P(75.78,11.25,'Calicut','r',True), P(79.85,6.93,'Colombo','b',True)]
west_india = [(66.4,25.8),(73.4,25.8),(73.4,20),(74.6,16),(76.3,11),(77.45,8.2),(77.45,6.9),(66.4,6.9)]
render('chart-whole.jpg', '50m', 30.0, 30.4, 990/41.4, 1.0, whole_ports, (62.5,13.7), (75.78,11.25),
       [(52,6.5),(59,9),(66,7),(55,0.5),(63,1),(71,2.5),(49,-4),(58,-6.5),(68,-5.5),(86,12.5),(89,7.5),(84,2),(95,-5),(80,-6)],
       (west_india, 0.95, (64.6,19.2)), [(54.5,16.2,'Arabian Sea'),(84,16.3,'Bay of Bengal'),(69.5,-8.3,'Indian Ocean')], compass=(46.5,-6.0,56), H=990)
zoom_ports = [P(75.78,11.25,'Calicut','r',True), P(76.24,9.96,'Cochin','r',False), P(79.85,6.93,'Colombo','r',True)]
render('chart-close.jpg', '10m', 70.6, 13.0, 150.0, 2.3, zoom_ports, (74.5,11.02), (75.78,11.25),
       [(71.45,11.5),(74.2,7.6),(77.6,6.9),(71.6,7.55),(81.9,11.6),(82.3,8.6)],
       (west_india, 0.33, (72.75,12.4)), [(70.95,9.05,'Laccadive Sea'),(80.6,12.4,'Bay of Bengal')], H=990)
