import glob,os,sys,re,pikepdf
from lxml import etree
from saxonche import PySaxonProcessor
from facturx import xml_check_xsd,get_xml_from_pdf
D='/usr/local/lib/python3.13/site-packages/facturx/xsd_and_schematron/'
proc=PySaxonProcessor(license=False); C={}
for k,p in(('EN16931','facturx-en16931/FACTUR-X_EN16931.xslt'),('FRANCE','cii-schematron-fr-ctc/BR-FR-Flux2-Schematron-CII.xslt')):
    C[k]=proc.new_xslt30_processor().compile_stylesheet(stylesheet_file=D+p)
def check(x,strict=True):
    open('/tmp/i.xml','w',encoding='utf8').write(x); out={}
    for k,c in C.items():
        r=etree.fromstring(c.transform_to_string(source_file='/tmp/i.xml').encode()); ns={'s':'http://purl.oclc.org/dsdl/svrl'}
        fired=len(r.findall('.//s:fired-rule',ns)); bad=[(e.get('id'),e.get('flag') or e.get('role'),' '.join(''.join(e.itertext()).split())[:230]) for e in r.findall('.//s:failed-assert',ns)+r.findall('.//s:successful-report',ns)]
        out[k]=(fired,bad)
    return out
if __name__=='__main__':
    for f in sorted(glob.glob('out/*.xml')):
        x=open(f,encoding='utf8').read()
        try: xml_check_xsd(x.encode(),flavor='factur-x',level='en16931'); s='XSD ok'
        except Exception as e: s='XSD KO '+str(e)[:300]
        o=check(x); print(f,s,*[f'{k}: {n} règles, {len(b)} erreur(s)' for k,(n,b) in o.items()],sep=' | ')
        for k,(n,b) in o.items():
            for z in b[:8]: print('     ',k,*z)
    x=open('out/seminaire.xml',encoding='utf8').read()
    print('--- erreurs volontaires')
    for k,v in {'sans PMT':x.replace('<ram:SubjectCode>PMT</ram:SubjectCode>',''),'cadre faux':x.replace('<ram:ID>S1</ram:ID>','<ram:ID>ZZ</ram:ID>'),'total faux':x.replace('<ram:GrandTotalAmount>4732.37','<ram:GrandTotalAmount>4700.00'),'adresse fausse':x.replace('schemeID="0225">898544408','schemeID="0225">123456789')}.items():
        assert v!=x; print(k,[z[0] for _,b in check(v).values() for z in b][:5])
    for f in sorted(glob.glob('out/*.pdf')):
        p=pikepdf.open(f); n=None
        try: n,x=get_xml_from_pdf(open(f,'rb').read(),check_xsd=False)
        except Exception: pass
        with p.open_metadata() as m: print(f,len(p.pages),'page(s) PDF/A',m.pdfa_status,'joint:',n)
