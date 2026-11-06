"""Conservative, traceable programme prefills from supplied Revit names."""
import re
import unicodedata


def programme_from_room(room):
    name=room.get('name',''); number=room.get('number','')
    text=unicodedata.normalize('NFKD',name).encode('ascii','ignore').decode().lower().strip()
    if number and text.endswith(' '+number.lower()): text=text[:-len(number)].strip()
    text=re.sub(r'[^a-z0-9]+',' ',text).strip()
    evidence='Revit room name: '+name
    def assigned(tag,label=None,**extra):
        return {'tag':tag,'sourceUse':{'kind':tag,'label':label or tag.replace('-',' ').title(),'evidence':evidence},**extra}
    if re.fullmatch(r'(?:stair|stairs|staircase|stairwell)',text): return assigned('stair','Stair')
    if re.fullmatch(r'(?:corridor|hallway|hall)',text): return assigned('corridor','Corridor')
    if re.fullmatch(r'(?:residential |office )?lobby',text): return assigned('lobby','Lobby')
    if re.fullmatch(r'(?:elevator|lift) lobby',text): return assigned('elevator-lobby','Lift lobby')
    if re.fullmatch(r'(?:elevator|lift)',text): return {'sourceUse':{'kind':'elevator','label':'Lift / elevator','evidence':evidence}}
    if re.fullmatch(r'(?:private|cellular|enclosed) office',text): return assigned('cellular','Private office')
    if re.fullmatch(r'(?:open plan office|open office|open plan|workstations)',text): return assigned('open-plan','Open office')
    if re.fullmatch(r'(?:office|office unit|office suite)',text): return {'sourceUse':{'kind':'office','label':'Office','evidence':evidence}}
    if re.fullmatch(r'(?:cafe|coffee shop|restaurant)',text):
        return {'tag':'cafe-kitchen','access':'public','sourceUse':{'kind':'public-cafe','label':'Public café','evidence':evidence+'; public café visit study, distinct from kitchen service.'}}
    # §11.8 W8 (owner 2026-11-05): outdoor dining and public open space keep today's outdoor record plus sourceUse.outdoorUse.
    # Bare "patio", "terrace", "square" and roof names are not matched (A).
    for pattern,use in [
        (r'(?:outdoor (?:covered )?dining|covered outdoor dining|outdoor seating|dining (?:patio|terrace)|cafe (?:patio|terrace))','dining'),
        (r'(?:(?:pocket |public )?park|(?:public )?plaza|(?:public )?courtyard|public open space)','open-space')]:
        if re.fullmatch(pattern,text):
            return {'tag':'other','access':'public','capacity':0,'sourceUse':{'kind':'outdoor','label':'Outdoor walking area','evidence':evidence+'; public walking permitted, but no seating count or independent destination demand inferred.','outdoorUse':use}}
    if re.search(r'\b(?:unit|apartment|residential suite)\b',text) and not re.search(r'\b(?:office|retail|commercial|mechanical)\b',text):
        result=assigned('unit','Residential unit')
        if re.search(r'\bstudio\b',text): result['unit']={'bedrooms':0}
        else:
            count=re.search(r'\b([0-9]+) bedroom\b',text)
            if count: result['unit']={'bedrooms':int(count.group(1))}
            else:
                detected=room.get('detectedBedroomCount',0)
                result['unit']={'bedrooms':detected}
                result['sourceUse']['evidence']+='; '+(str(detected)+' separate bedroom room records identified.' if detected else 'No separate bedroom identified; owner default: open plan, 0 bedrooms.')
        return result
    for pattern,tag in [
        (r'(?:cafe|cafe kitchen|kitchen|pantry|coffee|break room|mezzanine dining)','cafe-kitchen'),
        (r'(?:meeting|conference|boardroom)(?: room)?','meeting'),
        (r'(?:wc|toilet|washroom|restroom)s?','wc'),
        (r'(?:storage|store room)','storage'),(r'(?:retail|commercial retail)','retail'),
        (r'(?:laundry|laundry room)','laundry'),(r'(?:bike room|bicycle storage)','bike-room')]:
        if re.fullmatch(pattern,text): return assigned(tag)
    return {}
