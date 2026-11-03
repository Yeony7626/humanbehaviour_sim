#! python 3
# r: numpy==1.26.4
# r: shapely==2.0.7
"""Run in Rhino 8 ScriptEditor. Pair an explicitly selected open document."""
import os
import sys

APP_ORIGIN = "http://127.0.0.1:5175"
PORT = 18799
SOLID_BRANCH = None  # or an exact path, e.g. DAYLIGHT - CDS::Level 3 - Offices

# Import the package, so its session survives this script's local namespace.
rhino_tools_path = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if rhino_tools_path not in sys.path:
    sys.path.insert(0, rhino_tools_path)


def main(document=None):
    import Rhino
    from System.Collections import ArrayList
    from bridge.session import start, stop

    if document is None:
        documents = list(Rhino.RhinoDoc.OpenDocuments(False))
        if not documents:
            Rhino.UI.Dialogs.ShowMessage("Open a Rhino model before connecting the web simulator.", "Connect web simulator")
            return
        by_label = {"%s [document %s]" % (doc.Name or "Untitled", doc.RuntimeSerialNumber): doc for doc in documents}
        labels = ArrayList()
        for label in sorted(by_label): labels.Add(label)
        selected = Rhino.UI.Dialogs.ShowListBox("Connect web simulator", "Choose the model to read. Its geometry will remain unchanged.", labels)
        if selected is None: return
        document = by_label[str(selected)]

    try:
        link = start(document, app_origin=APP_ORIGIN, port=PORT, branch=SOLID_BRANCH)
    except Exception as error:
        Rhino.UI.Dialogs.ShowMessage("The connector could not start: %s" % error, "Connect web simulator")
        return
    accepted, _text = Rhino.UI.Dialogs.ShowEditBox(
        "Connect web simulator", "Copy this private link into your browser. Keep it private; it allows this app to read your selected model. Cancel stops the connector.", link, False)
    if not accepted: stop()


if __name__ == "__main__":
    main(globals().get("__rhino_doc__"))
