"""Standalone test adapter. Real application uses browser DOMParser; no Python at runtime."""
import json, sys, xml.etree.ElementTree as ET
def split(label):
    if label.startswith('{'):
        return label[1:].split('}', 1)
    return '', label
def unpack(e):
    ns, tag = split(e.tag)
    return {'namespaceURI': ns, 'localName': tag, 'attributes': [[*split(k), v] for k,v in e.attrib.items()],
            'children': [unpack(c) for c in e], 'textContent': ''.join(e.itertext())}
try:
    print(json.dumps(unpack(ET.fromstring(sys.stdin.read()))))
except ET.ParseError:
    print('null')
