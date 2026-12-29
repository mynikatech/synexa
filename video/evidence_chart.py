"""Operator-entered, attributed chart inserts; no automatic factual verification."""
import math
from PIL import ImageDraw

def validate_chart(chart):
    def text(v,n):
        return isinstance(v,str) and bool(v.strip()) and len(v)<=n and "\n" not in v and "\r" not in v
    if not isinstance(chart,dict) or not text(chart.get("title"),100) or not text(chart.get("unit"),24) or not text(chart.get("source"),140):
        raise ValueError("Enter chart title, unit and discussion/source attribution.")
    values=chart.get("values")
    if not isinstance(values,list) or not 1<=len(values)<=5:
        raise ValueError("Enter one to five comparable chart values.")
    for v in values:
        if not isinstance(v,dict) or not text(v.get("label"),45) or type(v.get("value")) not in (int,float) or not math.isfinite(v["value"]) or not 0<=v["value"]<=1e12 or chart["unit"]=="%" and v["value"]>100:
            raise ValueError("Invalid chart value or label.")
    if len({v["label"].strip().lower() for v in values})!=len(values):
        raise ValueError("Chart labels must be distinct.")

def draw_chart(im,chart,fonts):
    """High-contrast bars with a true zero baseline; percentages scaled to 100."""
    w,h=im.size;scale=w/(720 if h>w else 1280);vertical=h>w
    R=lambda x:round(x*scale)
    bw,bh=(720,1280) if vertical else (1280,720)
    d=ImageDraw.Draw(im)
    x0,x1=42,bw-42;y0,y1=(205,920) if vertical else (112,490)
    d.rounded_rectangle(tuple(R(x) for x in (x0,y0,x1,y1)),radius=R(14),fill="#091925",outline="#416374",width=R(2))
    def fitted(txt,x,y,sz,max_width,fill="#e8f3f6",bold=False):
        f=fonts.get(sz*scale,bold)
        while f.getlength(txt)>R(max_width) and sz>12:
            sz-=1;f=fonts.get(sz*scale,bold)
        if f.getlength(txt)>R(max_width):
            # Limit lengthy labels to the display width; original chart
            # retains the full input. Do not draw over adjacent values.
            while txt and f.getlength(txt+"…")>R(max_width):txt=txt[:-1]
            txt+="…"
        d.text((R(x),R(y)),txt,font=f,fill=fill)
    fitted(chart["title"],x0+24,y0+20,33,x1-x0-48,bold=True)
    fitted("DISCUSSION FIGURES · NOT INDEPENDENTLY VERIFIED",x0+24,y0+64,15,x1-x0-48,"#a5edf0",True)
    values=chart["values"];maximum=100 if chart["unit"]=="%" else max(1,max(v["value"] for v in values))
    start=y0+99;row_h=min(92,(y1-start-56)/len(values))
    for i,p in enumerate(values):
        y=start+i*row_h
        label=p["label"];value=f'{p["value"]:g} {chart["unit"]}'
        fitted(label,x0+24,y,21,(x1-x0)*.57,bold=True)
        # value is intentionally right-aligned against the axis.
        f=fonts.get(20*scale,True)
        d.text((R(x1-24),R(y)),value,font=f,fill="#a5edf0",anchor="ra")
        bar_y=y+30;bar_w=x1-x0-48;bar_h=min(16,row_h-31)
        d.rectangle(tuple(R(x) for x in (x0+24,bar_y,x1-24,bar_y+bar_h)),fill="#243845")
        if p["value"]>0:d.rectangle(tuple(R(x) for x in (x0+24,bar_y,x0+24+bar_w*p["value"]/maximum,bar_y+bar_h)),fill="#7ddbdc")
    # Give long source attributions two lines, preserving complete words.
    font=fonts.get(14*scale)
    lines=[];line=""
    for word in chart["source"].split():
        next_line=(line+" "+word).strip()
        if line and font.getlength(next_line)>R(x1-x0-48):
            lines.append(line);line=word
        else:line=next_line
    if line:lines.append(line)
    for i,line in enumerate(lines[:2]):
        fitted(line,x0+24,y1-42+i*18,14,x1-x0-48,"#a8c4ce")
    return im
