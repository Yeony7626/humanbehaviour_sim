using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Architecture;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Events;
using System.IO;
using System.Text.Json;

namespace BehaviorSim.Revit;

// All Revit API access stays on the UI thread; no transaction is opened.
public class App : IExternalApplication
{
    internal static string SessionRoot = "";
    string? modelPath;
    bool initialized;
    DateTime lastPoll;
    static string? enclosureLevelId;
    static string[] enclosureLevelIds = Array.Empty<string>();
    static HashSet<string> gradeLevelIds = new();
    public Result OnStartup(UIControlledApplication application)
    {
        var configPath = Environment.GetEnvironmentVariable("BEHAVIOR_SIM_REVIT_CONFIG");
        if (string.IsNullOrEmpty(configPath)) return Result.Succeeded;
        var config = JsonDocument.Parse(File.ReadAllText(configPath)).RootElement;
        SessionRoot = config.GetProperty("sessionRoot").GetString()!;
        modelPath = config.TryGetProperty("modelPath", out var path) ? path.GetString() : null;
        enclosureLevelId = config.TryGetProperty("enclosureLevelId", out var enclosureLevel) ? enclosureLevel.GetString() : null;
        enclosureLevelIds = config.TryGetProperty("enclosureLevelIds", out var enclosureLevels) ? enclosureLevels.EnumerateArray().Select(value=>value.GetString()!).Distinct().ToArray() : enclosureLevelId==null ? Array.Empty<string>() : new[]{enclosureLevelId};
        if(enclosureLevelIds.Length>24) throw new InvalidOperationException("Select at most 24 structural capture levels.");
        gradeLevelIds = config.TryGetProperty("gradeLevelIds", out var gradeLevels) ? gradeLevels.EnumerateArray().Select(value=>value.GetString()!).ToHashSet() : new();
        if(gradeLevelIds.Count>4) throw new InvalidOperationException("Select at most four explicitly reviewed ground levels.");
        Directory.CreateDirectory(SessionRoot);
        var panel = application.CreateRibbonPanel("Behavior sim");
        panel.AddItem(new PushButtonData("BehaviorSimCapture", "Sync to web", typeof(App).Assembly.Location, typeof(CaptureCommand).FullName));
        application.Idling += OnIdle;
        File.WriteAllText(Path.Combine(SessionRoot, "started.txt"), "Revit add-in loaded");
        return Result.Succeeded;
    }
    public Result OnShutdown(UIControlledApplication application) { application.Idling -= OnIdle; return Result.Succeeded; }
    void OnIdle(object? sender, IdlingEventArgs args)
    {
        args.SetRaiseWithoutDelay();
        if ((DateTime.UtcNow - lastPoll).TotalMilliseconds < 400) return;
        lastPoll = DateTime.UtcNow;
        var ui = (UIApplication)sender!;
        string? pendingId = null;
        try
        {
            if (!initialized)
            {
                initialized = true;
                if (!string.IsNullOrEmpty(modelPath) && ui.ActiveUIDocument == null) ui.OpenAndActivateDocument(modelPath);
                if (ui.ActiveUIDocument != null) WriteCapture(ui.ActiveUIDocument.Document, "initial");
            }
            var requestPath = Path.Combine(SessionRoot, "request.json");
            if (!File.Exists(requestPath)) return;
            using var request = JsonDocument.Parse(File.ReadAllText(requestPath));
            var id = request.RootElement.GetProperty("id").GetString()!;
            pendingId = id;
            File.Delete(requestPath);
            if (ui.ActiveUIDocument == null) throw new InvalidOperationException("Open the intended model in Revit before syncing.");
            WriteCapture(ui.ActiveUIDocument.Document, id);
        }
        catch (Exception error)
        {
            Atomic("error.json", new { message = error.ToString(), at = DateTime.UtcNow.ToString("O") });
            if (pendingId != null) Atomic("capture.json", new { requestId=pendingId, error="Revit could not capture the active model: " + error.Message });
        }
    }
    internal static void Atomic(string name, object value)
    {
        var path = Path.Combine(SessionRoot, name);
        File.WriteAllText(path + ".tmp", JsonSerializer.Serialize(value));
        for(int attempt=0;;attempt++)
        {
            try { File.Move(path + ".tmp", path, true); break; }
            catch(IOException) when(attempt<4) { System.Threading.Thread.Sleep(10); }
            catch(UnauthorizedAccessException) when(attempt<4) { System.Threading.Thread.Sleep(10); }
        }
    }
    static double[] XY(XYZ p) => new[] { p.X * .3048, p.Y * .3048 };
    static double[] XYZMetres(XYZ p) => new[] { p.X * .3048, p.Y * .3048, p.Z * .3048 };
    static string Name(Element e) => e.Name;
    static object? NominalCurtainOpening(Wall host,FamilyInstance door,double width)
    {
        if(host.CurtainGrid==null || host.Location is not LocationCurve location || location.Curve is not Line || width<=0)return null;
        using var options=new Options{DetailLevel=ViewDetailLevel.Fine,IncludeNonVisibleObjects=false};
        var geometry=door.get_Geometry(options);
        if(geometry==null)return null;
        var points=Solids(geometry).SelectMany(solid=>solid.Edges.Cast<Edge>()).SelectMany(edge=>edge.Tessellate()).ToArray();
        if(points.Length<8)return null;
        var tangent=new XYZ(-door.FacingOrientation.Y,door.FacingOrientation.X,0).Normalize();
        var normal=new XYZ(-tangent.Y,tangent.X,0);
        var us=points.Select(p=>p.DotProduct(tangent)).ToArray();
        var ns=points.Select(p=>p.DotProduct(normal)).ToArray();
        var span=us.Max()-us.Min();
        if(span<width-.01/.3048 || span>width+.3/.3048)return null;
        var bottom=points.Min(p=>p.Z);
        var height=door.get_Parameter(BuiltInParameter.DOOR_HEIGHT)?.AsDouble()??0;
        if(height<=0)height=door.Symbol.get_Parameter(BuiltInParameter.DOOR_HEIGHT)?.AsDouble()??0;
        if(height<=0)height=door.get_Parameter(BuiltInParameter.CURTAIN_WALL_PANELS_HEIGHT)?.AsDouble()??0;
        if(height<1.8/.3048 || bottom+height>points.Max(p=>p.Z)+.05/.3048)return null;
        var centerU=(us.Min()+us.Max())/2; var centerN=(ns.Min()+ns.Max())/2;
        XYZ At(double u,double z)=>tangent*u+normal*centerN+XYZ.BasisZ*z;
        var loop=new[]{At(centerU-width/2,bottom),At(centerU+width/2,bottom),At(centerU+width/2,bottom+height),At(centerU-width/2,bottom+height)};
        return new{panelId=door.UniqueId,hostId=host.UniqueId,points=loop.Select(p=>new[]{p.X*.3048,p.Y*.3048,p.Z*.3048}).ToArray(),
            evidence="Native Door family in a straight curtain wall; nominal Width/Height checked against actual instance solid edges. Review proposal, not an IFC cutout or measured jamb clearance."};
    }
    static double? FloorTopAt(Document doc,Element[] floors,XYZ point)
    {
        var heights=new List<double>();
        var ray=Line.CreateBound(point-XYZ.BasisZ*(.4/.3048),point+XYZ.BasisZ*(.4/.3048));
        foreach(var floor in floors)
        {
            var box=floor.get_BoundingBox(null);
            if(box==null || point.X<box.Min.X || point.X>box.Max.X || point.Y<box.Min.Y || point.Y>box.Max.Y)continue;
            try
            {
                using var options=new Options{DetailLevel=ViewDetailLevel.Fine,IncludeNonVisibleObjects=false};
                var geometry=floor.get_Geometry(options);
                if(geometry==null)continue;
                foreach(var face in Solids(geometry).SelectMany(solid=>solid.Faces.Cast<Face>()))
                {
                    if(face.Intersect(ray,out var hits)!=SetComparisonResult.Overlap || hits==null)continue;
                    foreach(IntersectionResult hit in hits)if(hit.XYZPoint!=null && hit.UVPoint!=null && face.ComputeNormal(hit.UVPoint).Z>.7)heights.Add(hit.XYZPoint.Z*.3048);
                }
            }
            catch(Autodesk.Revit.Exceptions.InvalidOperationException) { }
        }
        var unique=heights.DistinctBy(z=>Math.Round(z,5)).ToArray();
        // A finish floor and its structural slab can both intersect this ray.
        // The uppermost actual upward-facing surface is the walking finish.
        return unique.Length>0 ? unique.Max() : null;
    }
    static List<double[][]> Section(Room room, double z)
        => SectionGeometry(room.ClosedShell,z);
    static List<double[][]> SectionGeometry(GeometryElement geometryElement, double z)
        => Solids(geometryElement).SelectMany(solid=>SectionSolid(solid,z)).ToList();
    static IEnumerable<Solid> Solids(GeometryElement geometryElement)
    {
        foreach(var geometry in geometryElement)
        {
            if(geometry is Solid solid && solid.Faces.Size>0) yield return solid;
            else if(geometry is GeometryInstance instance) foreach(var child in Solids(instance.GetInstanceGeometry())) yield return child;
        }
    }
    static List<double[][]> SectionSolid(Solid solid, double z)
    {
        var segments = new List<double[][]>();
            foreach (Face face in solid.Faces)
            {
                var mesh = face.Triangulate();
                for (int i = 0; i < mesh.NumTriangles; i++)
                {
                    var triangle = mesh.get_Triangle(i);
                    var points = new List<XYZ>();
                    for (int j = 0; j < 3; j++)
                    {
                        var a = triangle.get_Vertex(j); var b = triangle.get_Vertex((j+1)%3);
                        if ((a.Z <= z && b.Z > z) || (b.Z <= z && a.Z > z))
                        { var t = (z-a.Z)/(b.Z-a.Z); points.Add(a+(b-a)*t); }
                    }
                    if (points.Count == 2 && points[0].DistanceTo(points[1]) > 1e-8) segments.Add(points.Select(XY).ToArray());
                }
            }
        return segments;
    }
    internal static void WriteCapture(Document doc, string requestId)
    {
        var modifiedBefore = doc.IsModified;
        // v8 inventory (W14.1 item 5): ids of every element written somewhere in the capture, per kind.
        var writtenRooms = new HashSet<string>(); var writtenDoors = new HashSet<string>(); var writtenStairs = new HashSet<string>();
        var writtenRuns = new HashSet<string>(); var writtenLandings = new HashSet<string>(); var writtenFurnishings = new HashSet<string>();
        var writtenFixtures = new HashSet<string>();
        // v8-only diagnostics go to inventory.diagnostics: the v7 diagnostics[] array is copied into bridge output, so it stays as v7 wrote it.
        var diagnostics3d = new List<object>();
        var rooms = new List<object>();
        var diagnostics = new List<object>();
        var nativeLevels = new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>().ToArray();
        using var options = new SpatialElementBoundaryOptions { SpatialElementBoundaryLocation = SpatialElementBoundaryLocation.Finish };
        foreach (Room room in new FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Rooms).WhereElementIsNotElementType())
        {
            var loops = new List<object>();
            var boundaries = room.GetBoundarySegments(options);
            if (boundaries != null) foreach (var loop in boundaries)
            {
                var points = new List<double[]>();
                var segments = new List<object>();
                foreach (var edge in loop)
                {
                    var curve = edge.GetCurve();
                    var tess = curve.Tessellate();
                    points.AddRange(tess.Take(tess.Count - 1).Select(XY));
                    var boundaryElement=doc.GetElement(edge.ElementId);
                    segments.Add(new { elementId = edge.ElementId.Value.ToString(), nativeId=boundaryElement?.UniqueId,
                        category=boundaryElement?.Category==null ? null : ((BuiltInCategory)boundaryElement.Category.Id.Value).ToString(),
                        categoryName=boundaryElement?.Category?.Name, curveType = curve.GetType().Name, points = tess.Select(XY).ToArray(),
                        points3d=tess.Select(XYZMetres).ToArray() });
                }
                loops.Add(new { points, segments });
            }
            var phaseId = room.get_Parameter(BuiltInParameter.ROOM_PHASE)?.AsElementId();
            var sections = new List<object>();
            if (room.Area > 0)
            {
                var baseZ = ((Level)doc.GetElement(room.LevelId)).Elevation + (room.get_Parameter(BuiltInParameter.ROOM_LOWER_OFFSET)?.AsDouble() ?? 0);
                foreach (var other in nativeLevels.Where(level => level.Elevation + 1.2/.3048 > baseZ && level.Elevation + 1.2/.3048 < baseZ + room.UnboundedHeight))
                {
                    try { var segments = Section(room, other.Elevation + 1.2/.3048); if (segments.Count > 0) sections.Add(new { levelId=other.UniqueId, segments }); }
                    catch (Exception error) { diagnostics.Add(new { severity="warning", code="ROOM_SECTION_UNSUPPORTED", message=error.Message, objectIds=new[] {room.UniqueId,other.UniqueId} }); }
                }
            }
            // v8 (spec §11.8 W14.1 item 1): the room volume. Base = level + ROOM_LOWER_OFFSET (the same base the sections use);
            // top = base + UnboundedHeight. Null where Revit has no value (unplaced or unbounded rooms).
            var roomLevel = doc.GetElement(room.LevelId) as Level;
            var baseOffsetParam = room.get_Parameter(BuiltInParameter.ROOM_LOWER_OFFSET);
            double? baseOffsetM = baseOffsetParam != null && baseOffsetParam.HasValue ? baseOffsetParam.AsDouble() * .3048 : null;
            double? baseElevationM = roomLevel == null ? null : roomLevel.Elevation * .3048 + (baseOffsetM ?? 0);
            var upperLevelId = room.get_Parameter(BuiltInParameter.ROOM_UPPER_LEVEL)?.AsElementId();
            var limitOffsetParam = room.get_Parameter(BuiltInParameter.ROOM_UPPER_OFFSET);
            double? unboundedHeightM = null;
            try { var h = room.UnboundedHeight; if (h > 0 && double.IsFinite(h)) unboundedHeightM = h * .3048; }
            catch (Exception error) { diagnostics3d.Add(new { severity="warning", code="ROOM_HEIGHT_UNSUPPORTED", message=error.Message, objectIds=new[] {room.UniqueId} }); }
            rooms.Add(new { id = room.UniqueId, elementId = room.Id.Value.ToString(), number = room.Number, name = Name(room), levelId = doc.GetElement(room.LevelId)?.UniqueId,
                phaseId = phaseId == null ? null : doc.GetElement(phaseId)?.UniqueId, areaM2 = room.Area * .3048 * .3048, loops, sections,
                point = room.Location is LocationPoint lp ? XY(lp.Point) : null,
                baseElevationM, baseOffsetM,
                upperLimitLevelId = upperLevelId == null || upperLevelId == ElementId.InvalidElementId ? null : doc.GetElement(upperLevelId)?.UniqueId,
                limitOffsetM = limitOffsetParam != null && limitOffsetParam.HasValue ? limitOffsetParam.AsDouble() * .3048 : (double?)null,
                unboundedHeightM,
                topElevationM = baseElevationM != null && unboundedHeightM != null ? baseElevationM + unboundedHeightM : null });
            writtenRooms.Add(room.UniqueId);
        }
        var phases = doc.Phases.Cast<Phase>().ToArray();
        var sourceFloors=new FilteredElementCollector(doc).WhereElementIsNotElementType().Where(e=>e.Category!=null && new[]{BuiltInCategory.OST_Floors,BuiltInCategory.OST_Toposolid,BuiltInCategory.OST_Ramps}.Contains((BuiltInCategory)e.Category.Id.Value)).ToArray();
        var doors = new List<object>();
        foreach (FamilyInstance door in new FilteredElementCollector(doc).OfClass(typeof(FamilyInstance)).WhereElementIsNotElementType().Cast<FamilyInstance>().Where(instance=>instance.Category!=null &&
            ((BuiltInCategory)instance.Category.Id.Value==BuiltInCategory.OST_Doors || ((BuiltInCategory)instance.Category.Id.Value==BuiltInCategory.OST_CurtainWallPanels && System.Text.RegularExpressions.Regex.IsMatch(instance.Symbol.FamilyName,@"\bdoor\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase)))))
        {
            var relations = new List<object>();
            foreach (var phase in phases)
            {
                try {
                    var status=door.GetPhaseStatus(phase.Id);
                    if(status!=ElementOnPhaseStatus.Existing && status!=ElementOnPhaseStatus.New) continue;
                    relations.Add(new { phaseId = phase.UniqueId, from = door.get_FromRoom(phase)?.UniqueId, to = door.get_ToRoom(phase)?.UniqueId });
                }
                catch (Autodesk.Revit.Exceptions.ArgumentException) { }
            }
            var width = door.get_Parameter(BuiltInParameter.DOOR_WIDTH)?.AsDouble() ?? 0;
            if (width <= 0) width = door.Symbol.get_Parameter(BuiltInParameter.DOOR_WIDTH)?.AsDouble() ?? 0;
            if(width<=0 && (BuiltInCategory)door.Category.Id.Value==BuiltInCategory.OST_CurtainWallPanels)width=door.get_Parameter(BuiltInParameter.CURTAIN_WALL_PANELS_WIDTH)?.AsDouble()??0;
            var facing = door.FacingOrientation;
            double[][]? cutout = null;
            double[]? cutDirection = null;
            string? cutoutError = null;
            object? curtainCell = null;
            double[][]? curtainCellPoints = null;
            object? nominalPanelOpening=null;
            if (door.Host is Wall host)
            {
                try
                {
                    var hole = Autodesk.Revit.DB.IFC.ExporterIFCUtils.GetInstanceCutoutFromWall(doc, host, door, out var direction);
                    cutDirection=new[]{direction.X,direction.Y,direction.Z};
                    cutout = hole?.SelectMany(curve => curve.Tessellate()).Select(p => new[] { p.X * .3048, p.Y * .3048, p.Z * .3048 }).ToArray();
                }
                catch (Exception error) { cutoutError = error.Message; }
                if(cutout==null && host.CurtainGrid!=null && door is Panel panel)
                {
                    try
                    {
                        var u=ElementId.InvalidElementId; var v=ElementId.InvalidElementId;
                        panel.GetRefGridLines(ref u,ref v);
                        var gridPanel=host.CurtainGrid.GetPanel(u,v);
                        if(gridPanel?.Id!=door.Id) throw new InvalidOperationException("Curtain grid panel identity did not match the door.");
                        using var cell=host.CurtainGrid.GetCell(u,v);
                        var loops=cell.PlanarizedCurveLoops.Cast<CurveArray>().Select(loop=>loop.Cast<Curve>().SelectMany(curve=>curve.Tessellate()).Select(p=>new[]{p.X*.3048,p.Y*.3048,p.Z*.3048}).ToArray()).ToArray();
                        if(loops.Length!=1) throw new InvalidOperationException("Curtain door cell has multiple boundary loops.");
                        curtainCellPoints=loops[0];
                        curtainCell=new{panelId=door.UniqueId,hostId=host.UniqueId,points=loops[0],evidence="Native curtain-grid cell matched by panel identity; nominal door width, not measured clear jamb width."};
                    }
                    catch(Exception error) { cutoutError += " Curtain cell: "+error.Message; }
                }
                if(cutout==null && curtainCell==null && host.CurtainGrid!=null)
                    try { nominalPanelOpening=NominalCurtainOpening(host,door,width); }
                    catch(Exception error) { cutoutError += " Curtain family: "+error.Message; }
            }
            object? floorContacts=null;
            // v8 (W14.1 item 4): floorContacts on every level (v7: grade levels only). Same probes, same ray and the same
            // centre z (the door's level elevation), so values on grade levels are exactly as v7 wrote them.
            if(door.Location is LocationPoint floorLocation && doc.GetElement(door.LevelId) is Level doorLevel)
            {
                var center=new XYZ(floorLocation.Point.X,floorLocation.Point.Y,doorLevel.Elevation);
                var normal=new XYZ(facing.X,facing.Y,0).Normalize();
                var offset=Math.Max(.5/.3048,(door.Host is Wall contactWall ? contactWall.Width/2 : 0)+.3/.3048);
                var points=new[]{center+normal*offset,center-normal*offset};
                var phase=phases.Last();
                // Z prefilter (v8 speed-up, same values): FloorTopAt's ray spans centre z ± 0.4 m, so a floor whose bounding box
                // misses that band (plus 0.01 m) cannot be hit; it is skipped before its geometry is read.
                var activeFloors=sourceFloors.Where(f=>f.GetPhaseStatus(phase.Id) is ElementOnPhaseStatus.Existing or ElementOnPhaseStatus.New)
                    .Where(f=>f.get_BoundingBox(null) is not BoundingBoxXYZ fb || (fb.Max.Z>=center.Z-.41/.3048 && fb.Min.Z<=center.Z+.41/.3048)).ToArray();
                floorContacts=points.Select(p=>new{point=XY(p),topM=FloorTopAt(doc,activeFloors,p)}).ToArray();
            }
            // v8 (W14.1 item 4): sill = level + INSTANCE_SILL_HEIGHT_PARAM; else the lowest z of the wall cutout, then of the
            // curtain-grid cell, then of the instance bounding box; sillSource says which.
            double? sillElevationM=null; string? sillSource=null;
            var sillParam=door.get_Parameter(BuiltInParameter.INSTANCE_SILL_HEIGHT_PARAM);
            if(sillParam!=null && sillParam.HasValue && doc.GetElement(door.LevelId) is Level sillLevel)
            { sillElevationM=(sillLevel.Elevation+sillParam.AsDouble())*.3048; sillSource="Level elevation + INSTANCE_SILL_HEIGHT_PARAM"; }
            else if(cutout!=null && cutout.Length>0) { sillElevationM=cutout.Min(p=>p[2]); sillSource="Lowest z of the native wall cutout"; }
            else if(curtainCellPoints!=null && curtainCellPoints.Length>0) { sillElevationM=curtainCellPoints.Min(p=>p[2]); sillSource="Lowest z of the native curtain-grid cell"; }
            else if(door.get_BoundingBox(null) is BoundingBoxXYZ doorBox) { sillElevationM=doorBox.Min.Z*.3048; sillSource="Lowest z of the instance bounding box (no sill parameter or cutout)"; }
            doors.Add(new { id = door.UniqueId, elementId = door.Id.Value.ToString(), name = Name(door), family = door.Symbol.FamilyName,
                mark=door.get_Parameter(BuiltInParameter.ALL_MODEL_MARK)?.AsString(), hostId=door.Host?.UniqueId,
                hostFunction=door.Host is Wall exteriorHost ? exteriorHost.WallType?.Function.ToString() : null,
                levelId = doc.GetElement(door.LevelId)?.UniqueId, point = door.Location is LocationPoint lp ? XY(lp.Point) : null,
                widthM = width * .3048, hostWidthM = door.Host is Wall wall ? wall.Width * .3048 : 0,
                tangent = new[] { -facing.Y, facing.X }, cutout, cutDirection, cutoutError, curtainCell, nominalPanelOpening, floorContacts,
                hostCurveType = door.Host is Wall hostWall && hostWall.Location is LocationCurve location ? location.Curve.GetType().Name : null,
                widthSource = "DOOR_WIDTH parameter (nominal; clear passage needs review)", relations,
                sillElevationM, sillSource });
            writtenDoors.Add(door.UniqueId);
        }
        var levels = new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>().Select(level => new { id = level.UniqueId, name = Name(level), elevationM = level.Elevation * .3048, grade=gradeLevelIds.Contains(level.UniqueId) }).ToArray();
        var furnishings = new List<object>();
        var furnitureTriangleCount=0;
        var furnitureMeshes=new Dictionary<string,object>();
        foreach(var category in new[]{BuiltInCategory.OST_Furniture,BuiltInCategory.OST_Casework})
        foreach(var item in new FilteredElementCollector(doc).OfCategory(category).WhereElementIsNotElementType())
        {
            var itemLevelId=doc.GetElement(item.LevelId)?.UniqueId;
            var solidTriangles=new List<double[][]>();
            string? solidMeshId=null;
            var solidTransform=new[]{new[]{1d,0d,0d,0d},new[]{0d,1d,0d,0d},new[]{0d,0d,1d,0d}};
            if(itemLevelId!=null && gradeLevelIds.Contains(itemLevelId))
            {
                try
                {
                    using var geometryOptions=new Options{DetailLevel=ViewDetailLevel.Fine,IncludeNonVisibleObjects=false};
                    var geometry=item.get_Geometry(geometryOptions);
                    if(geometry==null)throw new InvalidOperationException("No native furniture solid geometry.");
                    var instances=geometry.OfType<GeometryInstance>().ToArray();
                    GeometryElement meshGeometry=geometry;
                    if(instances.Length==1 && !geometry.OfType<Solid>().Any(s=>s.Faces.Size>0))
                    {
                        meshGeometry=instances[0].GetSymbolGeometry();
                        var t=instances[0].Transform;
                        solidTransform=new[]{new[]{t.BasisX.X,t.BasisY.X,t.BasisZ.X,t.Origin.X*.3048},new[]{t.BasisX.Y,t.BasisY.Y,t.BasisZ.Y,t.Origin.Y*.3048},new[]{t.BasisX.Z,t.BasisY.Z,t.BasisZ.Z,t.Origin.Z*.3048}};
                    }
                    foreach(var face in Solids(meshGeometry).SelectMany(s=>s.Faces.Cast<Face>()))
                    {
                        var mesh=face.Triangulate();
                        for(var i=0;i<mesh.NumTriangles;i++)
                        {
                            var triangle=mesh.get_Triangle(i);
                            solidTriangles.Add(Enumerable.Range(0,3).Select(j=>XYZMetres(triangle.get_Vertex(j))).ToArray());
                        }
                    }
                    if(solidTriangles.Count==0)throw new InvalidOperationException("No actual solid triangles in the native furniture instance.");
                    var meshBytes=JsonSerializer.SerializeToUtf8Bytes(solidTriangles);
                    solidMeshId=Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(meshBytes)).ToLowerInvariant();
                    if(!furnitureMeshes.ContainsKey(solidMeshId))
                    {
                        if(furnitureTriangleCount+solidTriangles.Count>60000)throw new InvalidOperationException("Bounded unique furniture mesh triangle limit reached.");
                        furnitureTriangleCount+=solidTriangles.Count;
                        furnitureMeshes.Add(solidMeshId,new{id=solidMeshId,triangles=solidTriangles});
                    }
                }
                catch(Exception error)
                {
                    solidMeshId=null;
                    diagnostics.Add(new{severity="warning",code="FURNITURE_SOLID_UNSUPPORTED",message=error.Message,objectIds=new[]{item.UniqueId}});
                }
            }
            foreach(var phase in phases)
            {
                if(item.GetPhaseStatus(phase.Id) is not (ElementOnPhaseStatus.Existing or ElementOnPhaseStatus.New)) continue;
                var point=item.Location is LocationPoint fp ? fp.Point : null;
                furnishings.Add(new { id=item.UniqueId,name=Name(item),family=(item as FamilyInstance)?.Symbol.FamilyName,category=category.ToString(),
                    levelId=itemLevelId,phaseId=phase.UniqueId,point=point==null?null:XY(point),zM=point?.Z*.3048,
                    facing=item is FamilyInstance facingInstance ? new[]{facingInstance.FacingOrientation.X,facingInstance.FacingOrientation.Y} : null,
                    solidMeshId,solidTransform,geometryEvidence="Native solid mesh in local metres with the actual native instance transform; repeated identical meshes shared by content hash. No bounding-box footprint.",
                    locationEvidence=point==null ? "No native LocationPoint; no destination inferred." : "Native family LocationPoint; furniture origin, not verified seating or standing clearance." });
                writtenFurnishings.Add(item.UniqueId);
            }
        }
        var groundGeometry=CaptureGroundGeometry(doc,nativeLevels,phases,diagnostics);
        var writtenFloorGeometry=new HashSet<string>(); var floorGeometrySkips=new Dictionary<string,string>();
        var floorGeometry=CaptureFloorGeometry(doc,phases,diagnostics3d,writtenFloorGeometry,floorGeometrySkips);
        var enclosureGeometry = new List<object>();
        foreach(var selectedEnclosureLevelId in enclosureLevelIds)
        {
            var level=nativeLevels.SingleOrDefault(l=>l.UniqueId==selectedEnclosureLevelId);
            if (level == null) throw new InvalidOperationException("The selected enclosure-analysis level is missing.");
            var phase=phases.Last();
            var materials=new List<object>();
            using var geometryOptions=new Options {DetailLevel=ViewDetailLevel.Fine,IncludeNonVisibleObjects=false};
            var categories=new[] {BuiltInCategory.OST_Walls,BuiltInCategory.OST_StructuralColumns,BuiltInCategory.OST_Columns,BuiltInCategory.OST_Floors,
                BuiltInCategory.OST_CurtainWallPanels,BuiltInCategory.OST_CurtainWallMullions,BuiltInCategory.OST_Railings};
            foreach (var category in categories)
            foreach (Element element in new FilteredElementCollector(doc).OfCategory(category).WhereElementIsNotElementType())
            {
                var phaseStatus=element.GetPhaseStatus(phase.Id);
                if (phaseStatus != ElementOnPhaseStatus.Existing && phaseStatus != ElementOnPhaseStatus.New) continue;
                BoundingBoxXYZ? envelope=null;
                try
                {
                    var z=category==BuiltInCategory.OST_Floors ? level.Elevation-.005/.3048 : level.Elevation+1.2/.3048;
                    var bounds=element.get_BoundingBox(null);
                    envelope=bounds;
                    if(bounds==null || z<bounds.Min.Z || z>bounds.Max.Z) continue;
                    var geometry=element.get_Geometry(geometryOptions);
                    if (geometry == null) throw new InvalidOperationException("Native structural geometry is unavailable inside its section bounds.");
                    var solidSections=Solids(geometry).Select(solid=>SectionSolid(solid,z)).Where(section=>section.Count>0).ToArray();
                    if (solidSections.Length == 0) continue;
                    materials.Add(new {id=element.UniqueId,elementId=element.Id.Value.ToString(),category=category.ToString(),name=element.Name,solidSections});
                }
                catch(Exception error) { diagnostics.Add(new {severity="warning",code="ENCLOSURE_MATERIAL_UNSUPPORTED",message="Structural section could not be read: "+element.Name+" ("+category+"). "+error.Message,objectIds=new[]{element.UniqueId},
                    levelId=level.UniqueId,phaseId=phase.UniqueId,category=category.ToString(),detail=error.ToString(),
                    bounds=envelope==null ? null : new[]{new[]{envelope.Min.X*.3048,envelope.Min.Y*.3048,envelope.Min.Z*.3048},new[]{envelope.Max.X*.3048,envelope.Max.Y*.3048,envelope.Max.Z*.3048}}}); }
            }
            var cutouts=new List<object>();
            foreach (FamilyInstance window in new FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Windows).WhereElementIsNotElementType())
            {
                var status=window.GetPhaseStatus(phase.Id);
                if(status!=ElementOnPhaseStatus.Existing && status!=ElementOnPhaseStatus.New) continue;
                if (window.Host is not Wall wall) continue;
                var box=window.get_BoundingBox(null);
                if(box==null || level.Elevation+1.2/.3048<box.Min.Z || level.Elevation+1.2/.3048>box.Max.Z) continue;
                try
                {
                    var loop=Autodesk.Revit.DB.IFC.ExporterIFCUtils.GetInstanceCutoutFromWall(doc,wall,window,out var direction);
                    if(loop == null) continue;
                    cutouts.Add(new {id=window.UniqueId,hostId=wall.UniqueId,hostWidthM=wall.Width*.3048,kind="window",direction=new[]{direction.X,direction.Y,direction.Z},
                        points=loop.SelectMany(c=>c.Tessellate()).Select(p=>new[]{p.X*.3048,p.Y*.3048,p.Z*.3048}).ToArray()});
                }
                catch(Exception error) { diagnostics.Add(new {severity="warning",code="WINDOW_CUTOUT_UNSUPPORTED",message=error.Message,objectIds=new[]{window.UniqueId}}); }
            }
            var fixtures=new List<object>();
            foreach(var category in new[]{BuiltInCategory.OST_PlumbingFixtures,BuiltInCategory.OST_SpecialityEquipment,BuiltInCategory.OST_MechanicalEquipment,BuiltInCategory.OST_Casework})
            foreach(FamilyInstance fixture in new FilteredElementCollector(doc).OfCategory(category).WhereElementIsNotElementType().OfType<FamilyInstance>())
            {
                var status=fixture.GetPhaseStatus(phase.Id);
                if(status!=ElementOnPhaseStatus.Existing && status!=ElementOnPhaseStatus.New) continue;
                var point=fixture.Location is LocationPoint fp ? fp.Point : null;
                var box=fixture.get_BoundingBox(null);
                if(box==null || box.Max.Z < level.Elevation || box.Min.Z > level.Elevation+3/.3048) continue;
                // facing: the native FacingOrientation (spec §11.8 W3: a fixture target lies 0.6 m along it).
                fixtures.Add(new {id=fixture.UniqueId,category=category.ToString(),name=fixture.Name,family=fixture.Symbol.FamilyName,
                    point=point==null ? null : XY(point),zM=point?.Z*.3048,facing=new[]{fixture.FacingOrientation.X,fixture.FacingOrientation.Y},
                    bounds=new[]{new[]{box.Min.X*.3048,box.Min.Y*.3048,box.Min.Z*.3048},new[]{box.Max.X*.3048,box.Max.Y*.3048,box.Max.Z*.3048}}});
                writtenFixtures.Add(fixture.UniqueId);
            }
            var viewIds=new FilteredElementCollector(doc).OfClass(typeof(ViewPlan)).Cast<ViewPlan>().Where(view=>view.GenLevel?.Id==level.Id && view.get_Parameter(BuiltInParameter.VIEW_PHASE)?.AsElementId()==phase.Id).Select(view=>view.Id).ToHashSet();
            var annotations=new FilteredElementCollector(doc).OfClass(typeof(TextNote)).Cast<TextNote>().Where(note=>viewIds.Contains(note.OwnerViewId)).Select(note=>new{id=note.UniqueId,text=note.Text,point=XY(note.Coord),phaseId=phase.UniqueId}).ToArray();
            enclosureGeometry.Add(new{levelId=level.UniqueId,phaseId=phase.UniqueId,floorElevationM=level.Elevation*.3048,sectionElevationM=level.Elevation*.3048+1.2,
                floorSectionElevationM=level.Elevation*.3048-.005,materialCategories=categories.Select(c=>c.ToString()).ToArray(),materials,cutouts,fixtures,annotations});
        }
        // stairs[] (spec §11.8 W2): one row per native stair element and phase, its vertical extent (bounds z) and its runs
        // (path length, actual run width, absolute base / top elevation), so a stair link serves exactly the levels it spans.
        var stairs=new List<object>();
        foreach(var stair in new FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Stairs).WhereElementIsNotElementType().OfType<Stairs>())
        foreach(var phase in phases)
        {
            var status=stair.GetPhaseStatus(phase.Id);
            if(status!=ElementOnPhaseStatus.Existing && status!=ElementOnPhaseStatus.New) continue;
            var box=stair.get_BoundingBox(null);
            if(box==null) continue;
            var runs=new List<object>();
            foreach(var runId in stair.GetStairsRuns())
            {
                if(doc.GetElement(runId) is not StairsRun run) continue;
                double length=0;
                try { length=run.GetStairsPath().Sum(curve=>curve.Length)*.3048; } catch(Exception) { length=0; }
                // v8 (W14.1 item 3): foot = start of the first stairs-path curve at the run's base elevation, head = end of the
                // last curve at its top elevation (the v7 stair.BaseElevation + run elevation convention). Null if no path.
                double[]? foot=null, head=null;
                try
                {
                    var path=run.GetStairsPath().ToList();
                    if(path.Count>0)
                    {
                        var start=path[0].GetEndPoint(0); var end=path[path.Count-1].GetEndPoint(1);
                        foot=new[]{start.X*.3048,start.Y*.3048,(stair.BaseElevation+run.BaseElevation)*.3048};
                        head=new[]{end.X*.3048,end.Y*.3048,(stair.BaseElevation+run.TopElevation)*.3048};
                    }
                }
                catch(Exception error) { diagnostics3d.Add(new{severity="warning",code="STAIR_RUN_PATH_UNSUPPORTED",message=error.Message,objectIds=new[]{run.UniqueId}}); }
                runs.Add(new {id=run.UniqueId,lengthM=length>0 ? length : (double?)null,widthM=run.ActualRunWidth>0 ? run.ActualRunWidth*.3048 : (double?)null,
                    baseElevationM=(stair.BaseElevation+run.BaseElevation)*.3048,topElevationM=(stair.BaseElevation+run.TopElevation)*.3048,foot,head});
                writtenRuns.Add(run.UniqueId);
            }
            // v8 (W14.1 item 3): landings; elevation = stair.BaseElevation + landing.BaseElevation (the runs' convention),
            // loop = the landing footprint boundary in plan (x, y, m).
            var landings=new List<object>();
            foreach(var landingId in stair.GetStairsLandings())
            {
                if(doc.GetElement(landingId) is not StairsLanding landing) continue;
                double[][]? landingLoop=null;
                try { landingLoop=landing.GetFootprintBoundary().SelectMany(curve=>{ var t=curve.Tessellate(); return t.Take(t.Count-1); }).Select(XY).ToArray(); }
                catch(Exception error) { diagnostics3d.Add(new{severity="warning",code="STAIR_LANDING_UNSUPPORTED",message=error.Message,objectIds=new[]{landing.UniqueId}}); }
                landings.Add(new{id=landing.UniqueId,elevationM=(stair.BaseElevation+landing.BaseElevation)*.3048,loop=landingLoop});
                writtenLandings.Add(landing.UniqueId);
            }
            stairs.Add(new {id=stair.UniqueId,name=stair.Name,category="OST_Stairs",phaseId=phase.UniqueId,
                bounds=new[]{new[]{box.Min.X*.3048,box.Min.Y*.3048,box.Min.Z*.3048},new[]{box.Max.X*.3048,box.Max.Y*.3048,box.Max.Z*.3048}},runs,landings});
            writtenStairs.Add(stair.UniqueId);
        }
        var inventory=CaptureInventory(doc,phases,diagnostics3d,writtenRooms,writtenDoors,writtenStairs,writtenRuns,writtenLandings,
            writtenFloorGeometry,floorGeometrySkips,writtenFurnishings,writtenFixtures);
        if (doc.IsModified != modifiedBefore) throw new InvalidOperationException("Read-only capture changed the document modified state.");
        Atomic("capture.json", new { requestId, capturedAt = DateTime.UtcNow.ToString("O"), applicationVersion = doc.Application.VersionNumber,
            document = new { id = doc.ProjectInformation.UniqueId, name = Path.GetFileName(doc.PathName), unitSystem = "Metres (converted from Revit internal feet)" },
            persistentProjectId = doc.ProjectInformation.UniqueId, sectionMode="walking-height",
            sourcePath = doc.PathName, modifiedBefore, modifiedAfter = doc.IsModified, elementCount = new FilteredElementCollector(doc).WhereElementIsNotElementType().GetElementCount(),
            levels, phases = phases.Select(phase => new { id = phase.UniqueId, name = phase.Name }).ToArray(), rooms, doors, furnishings, furnitureMeshes=furnitureMeshes.Values.ToArray(), enclosureGeometry, groundGeometry, stairs, captureVersion=8, diagnostics,
            floorGeometry, inventory });
    }

    static List<object> CaptureGroundGeometry(Document doc,Level[] levels,Phase[] phases,List<object> diagnostics)
    {
        var result=new List<object>();
        var selected=levels.Where(l=>gradeLevelIds.Contains(l.UniqueId)).ToArray();
        if(selected.Length==0)return result;
        var roomBounds=new FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Rooms).WhereElementIsNotElementType()
            .Where(r=>gradeLevelIds.Contains(doc.GetElement(r.LevelId)?.UniqueId??""))
            .Select(r=>r.get_BoundingBox(null)).Where(b=>b!=null).ToArray();
        if(roomBounds.Length==0)return result;
        var minX=roomBounds.Min(b=>b.Min.X)-2/.3048;var maxX=roomBounds.Max(b=>b.Max.X)+2/.3048;
        var minY=roomBounds.Min(b=>b.Min.Y)-2/.3048;var maxY=roomBounds.Max(b=>b.Max.Y)+2/.3048;
        var minZ=selected.Min(l=>l.Elevation)-.5/.3048;var maxZ=selected.Max(l=>l.Elevation)+.5/.3048;
        var categories=new[]{BuiltInCategory.OST_Floors,BuiltInCategory.OST_Toposolid,BuiltInCategory.OST_Ramps,BuiltInCategory.OST_Stairs,BuiltInCategory.OST_StairsRuns,BuiltInCategory.OST_StairsLandings};
        int triangleCount=0;
        foreach(var category in categories)
        foreach(var element in new FilteredElementCollector(doc).OfCategory(category).WhereElementIsNotElementType())
        {
            var box=element.get_BoundingBox(null);
            if(box==null || box.Max.X<minX || box.Min.X>maxX || box.Max.Y<minY || box.Min.Y>maxY || box.Max.Z<minZ || box.Min.Z>maxZ)continue;
            foreach(var phase in phases)
            {
                if(element.GetPhaseStatus(phase.Id) is not (ElementOnPhaseStatus.Existing or ElementOnPhaseStatus.New))continue;
                var bounds=new[]{XYZMetres(box.Min),XYZMetres(box.Max)};
                try
                {
                    using var options=new Options{DetailLevel=ViewDetailLevel.Fine,IncludeNonVisibleObjects=false};
                    var geometry=element.get_Geometry(options);
                    if(geometry==null)throw new InvalidOperationException("No native solid geometry.");
                    var surfaces=new List<object>();
                    foreach(var face in Solids(geometry).SelectMany(s=>s.Faces.Cast<Face>()))
                    {
                        var uv=face.GetBoundingBox();
                        if(face.ComputeNormal((uv.Min+uv.Max)*.5).Z<=.1)continue;
                        var mesh=face.Triangulate();var triangles=new List<double[][]>();
                        for(int i=0;i<mesh.NumTriangles;i++)
                        {
                            var t=mesh.get_Triangle(i);
                            if(Enumerable.Range(0,3).All(j=>t.get_Vertex(j).Z<minZ || t.get_Vertex(j).Z>maxZ))continue;
                            if(++triangleCount>40000)throw new InvalidOperationException("Bounded ground surface triangle limit reached; remaining geometry is unresolved.");
                            triangles.Add(Enumerable.Range(0,3).Select(j=>XYZMetres(t.get_Vertex(j))).ToArray());
                        }
                        if(triangles.Count==0)continue;
                        var material=doc.GetElement(face.MaterialElementId);
                        surfaces.Add(new{materialId=material?.UniqueId,materialName=material?.Name,
                            loops=face.GetEdgesAsCurveLoops().Select(loop=>loop.SelectMany(c=>c.Tessellate()).Select(XYZMetres).ToArray()).ToArray(),triangles});
                    }
                    var paths=new List<double[][]>();
                    if(element is StairsRun run)paths.AddRange(run.GetStairsPath().Select(curve=>curve.Tessellate().Select(XYZMetres).ToArray()));
                    result.Add(new{id=element.UniqueId,category=category.ToString(),name=element.Name,levelId=doc.GetElement(element.LevelId)?.UniqueId,
                        phaseId=phase.UniqueId,bounds,surfaces,paths,
                        pathEvidence=paths.Count>0 ? "Native StairsRun.GetStairsPath curves; verify supported landing endpoints before connecting." : "No native connector centerline API geometry captured; surfaces alone do not establish a ramp route."});
                }
                catch(Exception error)
                {
                    diagnostics.Add(new{severity="warning",code="GROUND_GEOMETRY_UNSUPPORTED",message=error.Message,objectIds=new[]{element.UniqueId,phase.UniqueId},bounds});
                }
            }
        }
        return result;
    }

    static readonly BuiltInCategory[] FloorGeometryCategories={BuiltInCategory.OST_Floors,BuiltInCategory.OST_Toposolid,BuiltInCategory.OST_Ramps,
        BuiltInCategory.OST_Stairs,BuiltInCategory.OST_StairsRuns,BuiltInCategory.OST_StairsLandings};
    static bool InAnyPhase(Element element,Phase[] phases)
    {
        foreach(var phase in phases)
        {
            try { if(element.GetPhaseStatus(phase.Id) is ElementOnPhaseStatus.Existing or ElementOnPhaseStatus.New) return true; }
            catch(Autodesk.Revit.Exceptions.ArgumentException) { return true; }
        }
        return false;
    }

    // floorGeometry[] (v8, spec §11.8 W14.1 item 2): the groundGeometry row shape for every element of the six categories,
    // one row per phase it exists in, on every level, with no grade band (neither the z band nor the 2 m XY band around grade
    // rooms). Upward faces only (normal z > 0.1, as groundGeometry). Loops always; triangles only for non-planar faces,
    // at most 40 000 per capture; past that a face keeps its loops, its triangles are [] and the element is listed in
    // FLOOR_GEOMETRY_TRUNCATED (inventory.diagnostics).
    static List<object> CaptureFloorGeometry(Document doc,Phase[] phases,List<object> diagnostics3d,HashSet<string> written,Dictionary<string,string> skips)
    {
        var result=new List<object>();
        var truncated=new List<string>();
        int triangleCount=0; bool budgetSpent=false;
        foreach(var category in FloorGeometryCategories)
        foreach(var element in new FilteredElementCollector(doc).OfCategory(category).WhereElementIsNotElementType())
        {
            var inPhases=phases.Where(phase=>{ try { return element.GetPhaseStatus(phase.Id) is ElementOnPhaseStatus.Existing or ElementOnPhaseStatus.New; } catch(Autodesk.Revit.Exceptions.ArgumentException) { return false; } }).ToArray();
            if(inPhases.Length==0) { skips[element.UniqueId]="phase status: not existing or new in any phase"; continue; }
            var box=element.get_BoundingBox(null);
            var bounds=box==null ? null : new[]{XYZMetres(box.Min),XYZMetres(box.Max)};
            try
            {
                using var options=new Options{DetailLevel=ViewDetailLevel.Fine,IncludeNonVisibleObjects=false};
                var geometry=element.get_Geometry(options);
                if(geometry==null)throw new InvalidOperationException("No native solid geometry.");
                var surfaces=new List<object>();
                var elementTruncated=false;
                foreach(var face in Solids(geometry).SelectMany(solid=>solid.Faces.Cast<Face>()))
                {
                    var uv=face.GetBoundingBox();
                    if(face.ComputeNormal((uv.Min+uv.Max)*.5).Z<=.1)continue;
                    var triangles=new List<double[][]>();
                    if(face is not PlanarFace)
                    {
                        var mesh=face.Triangulate();
                        if(budgetSpent || triangleCount+mesh.NumTriangles>40000) { budgetSpent=true; elementTruncated=true; }
                        else
                        {
                            triangleCount+=mesh.NumTriangles;
                            for(int i=0;i<mesh.NumTriangles;i++)
                            {
                                var t=mesh.get_Triangle(i);
                                triangles.Add(Enumerable.Range(0,3).Select(j=>XYZMetres(t.get_Vertex(j))).ToArray());
                            }
                        }
                    }
                    var material=doc.GetElement(face.MaterialElementId);
                    surfaces.Add(new{materialId=material?.UniqueId,materialName=material?.Name,
                        loops=face.GetEdgesAsCurveLoops().Select(loop=>loop.SelectMany(c=>c.Tessellate()).Select(XYZMetres).ToArray()).ToArray(),triangles});
                }
                if(elementTruncated) truncated.Add(element.UniqueId);
                var paths=new List<double[][]>();
                if(element is StairsRun run)
                    try { paths.AddRange(run.GetStairsPath().Select(curve=>curve.Tessellate().Select(XYZMetres).ToArray())); }
                    catch(Exception) { }
                foreach(var phase in inPhases)
                    result.Add(new{id=element.UniqueId,category=category.ToString(),name=element.Name,levelId=doc.GetElement(element.LevelId)?.UniqueId,
                        phaseId=phase.UniqueId,bounds,surfaces,paths,
                        pathEvidence=paths.Count>0 ? "Native StairsRun.GetStairsPath curves; verify supported landing endpoints before connecting." : "No native connector centerline API geometry captured; surfaces alone do not establish a ramp route."});
                written.Add(element.UniqueId);
            }
            catch(Exception error)
            {
                skips[element.UniqueId]="geometry unreadable: "+error.Message;
                diagnostics3d.Add(new{severity="warning",code="FLOOR_GEOMETRY_UNSUPPORTED",message=error.Message,objectIds=new[]{element.UniqueId},bounds});
            }
        }
        if(truncated.Count>0)
            diagnostics3d.Add(new{severity="warning",code="FLOOR_GEOMETRY_TRUNCATED",
                message="Floor geometry triangle limit (40 000) reached; these elements keep their face loops but some non-planar faces have no triangles.",
                objectIds=truncated.ToArray()});
        return result;
    }

    // inventory (v8, spec §11.8 W14.1 item 5): per category the count in the host document and how many were written; one
    // skipped row per host element not written anywhere in the capture; linked models counted per link (one skipped row
    // per link instance). v7 arrays are not filtered by this: an element v7 wrote is still written.
    static object CaptureInventory(Document doc,Phase[] phases,List<object> diagnostics3d,HashSet<string> writtenRooms,HashSet<string> writtenDoors,
        HashSet<string> writtenStairs,HashSet<string> writtenRuns,HashSet<string> writtenLandings,HashSet<string> writtenFloorGeometry,
        Dictionary<string,string> floorGeometrySkips,HashSet<string> writtenFurnishings,HashSet<string> writtenFixtures)
    {
        const string phaseReason="phase status: not existing or new in any phase";
        var liftDoor=new System.Text.RegularExpressions.Regex(@"\b(?:elevator|lift)\b.*\bdoor\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var doorWord=new System.Text.RegularExpressions.Regex(@"\bdoor\b",System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        string FamilyAndName(Element e)=>((e as FamilyInstance)?.Symbol?.FamilyName??"")+" "+e.Name;
        var categories=new List<object>();
        var skipped=new List<object>();
        void Count(string label,BuiltInCategory[] cats,Func<Element,bool> include,HashSet<string> written,Func<Element,string> reason)
        {
            int host=0,writtenCount=0,nonPrimary=0;
            var seen=new HashSet<string>();
            foreach(var cat in cats)
            foreach(var element in new FilteredElementCollector(doc).OfCategory(cat).WhereElementIsNotElementType())
            {
                if(!include(element) || !seen.Add(element.UniqueId)) continue;
                host++;
                if(element.DesignOption is DesignOption option && !option.IsPrimary) nonPrimary++;
                if(written.Contains(element.UniqueId)) { writtenCount++; continue; }
                string why;
                try { why=reason(element); } catch(Exception error) { why="not written: "+error.Message; }
                skipped.Add(new{id=element.UniqueId,elementId=element.Id.Value.ToString(),category=cat.ToString(),kind=label,
                    mark=element.get_Parameter(BuiltInParameter.ALL_MODEL_MARK)?.AsString(),name=element.Name,reason=why});
            }
            categories.Add(new{kind=label,categories=cats.Select(c=>c.ToString()).ToArray(),hostCount=host,writtenCount,skippedCount=host-writtenCount,nonPrimaryDesignOptionCount=nonPrimary});
        }
        Func<Element,bool> all=_=>true;
        Count("rooms",new[]{BuiltInCategory.OST_Rooms},all,writtenRooms,e=>e is Room ? "not written" : "not a Room element");
        Count("doors",new[]{BuiltInCategory.OST_Doors},all,writtenDoors,e=>e is FamilyInstance ? "not written" : "not a family instance");
        // Curtain-door candidates: curtain panels whose family or type name contains "door"; written iff the v7 door test (\bdoor\b in the family name) took them.
        Count("curtain-door candidates",new[]{BuiltInCategory.OST_CurtainWallPanels},e=>FamilyAndName(e).Contains("door",StringComparison.OrdinalIgnoreCase),writtenDoors,
            e=>e is not FamilyInstance ? "not a family instance" : doorWord.IsMatch((e as FamilyInstance)!.Symbol.FamilyName) ? "not written" : "family not matching the door test (whole word \"door\" in the family name): "+(e as FamilyInstance)!.Symbol.FamilyName);
        Count("stairs",new[]{BuiltInCategory.OST_Stairs},all,writtenStairs,e=>e is not Stairs ? "not a component stair (Stairs API unavailable)" : !InAnyPhase(e,phases) ? phaseReason : e.get_BoundingBox(null)==null ? "no location (no bounding box)" : "not written");
        Count("stair runs",new[]{BuiltInCategory.OST_StairsRuns},all,writtenRuns,e=>e is not StairsRun run ? "not a stairs run" : !InAnyPhase(e,phases) ? phaseReason : writtenStairs.Contains(doc.GetElement(run.GetStairs().Id)?.UniqueId??"") ? "not written" : "its stair is not written");
        Count("stair landings",new[]{BuiltInCategory.OST_StairsLandings},all,writtenLandings,e=>e is not StairsLanding landing ? "not a stairs landing" : !InAnyPhase(e,phases) ? phaseReason : writtenStairs.Contains(doc.GetElement(landing.GetStairs().Id)?.UniqueId??"") ? "not written" : "its stair is not written");
        Func<Element,string> floorReason=e=>floorGeometrySkips.TryGetValue(e.UniqueId,out var why) ? why : "not written";
        Count("floors",new[]{BuiltInCategory.OST_Floors},all,writtenFloorGeometry,floorReason);
        Count("toposolids",new[]{BuiltInCategory.OST_Toposolid},all,writtenFloorGeometry,floorReason);
        Count("ramps",new[]{BuiltInCategory.OST_Ramps},all,writtenFloorGeometry,floorReason);
        Func<Element,string> fixtureReason=e=>e is not FamilyInstance ? "not a family instance" : !InAnyPhase(e,phases) ? phaseReason : e.get_BoundingBox(null)==null ? "no location (no bounding box)"
            : enclosureLevelIds.Length==0 ? "no enclosure level selected (fixtures are captured per enclosure level)" : "outside every captured enclosure level (level to +3 m), or not in the latest phase";
        Count("plumbing fixtures",new[]{BuiltInCategory.OST_PlumbingFixtures},all,writtenFixtures,fixtureReason);
        var furnitureWritten=new HashSet<string>(writtenFurnishings);
        Count("furniture",new[]{BuiltInCategory.OST_Furniture},all,furnitureWritten,e=>!InAnyPhase(e,phases) ? phaseReason : "not written");
        var caseworkWritten=new HashSet<string>(writtenFurnishings); caseworkWritten.UnionWith(writtenFixtures);
        Count("casework",new[]{BuiltInCategory.OST_Casework},all,caseworkWritten,e=>!InAnyPhase(e,phases) ? phaseReason : "not written");
        Count("lift-door equipment",new[]{BuiltInCategory.OST_SpecialityEquipment,BuiltInCategory.OST_MechanicalEquipment,BuiltInCategory.OST_PlumbingFixtures,BuiltInCategory.OST_Casework},
            e=>liftDoor.IsMatch(FamilyAndName(e)),writtenFixtures,fixtureReason);
        var links=new List<object>();
        foreach(var link in new FilteredElementCollector(doc).OfClass(typeof(RevitLinkInstance)).Cast<RevitLinkInstance>())
        {
            Document? linked=null;
            try { linked=link.GetLinkDocument(); } catch(Exception) { }
            Dictionary<string,int>? counts=null;
            if(linked!=null)
            {
                counts=new Dictionary<string,int>();
                foreach(var (label,cat) in new[]{("rooms",BuiltInCategory.OST_Rooms),("doors",BuiltInCategory.OST_Doors),("curtain wall panels",BuiltInCategory.OST_CurtainWallPanels),
                    ("stairs",BuiltInCategory.OST_Stairs),("stair runs",BuiltInCategory.OST_StairsRuns),("stair landings",BuiltInCategory.OST_StairsLandings),("floors",BuiltInCategory.OST_Floors),
                    ("ramps",BuiltInCategory.OST_Ramps),("plumbing fixtures",BuiltInCategory.OST_PlumbingFixtures),("furniture",BuiltInCategory.OST_Furniture),("casework",BuiltInCategory.OST_Casework)})
                    counts[label]=new FilteredElementCollector(linked).OfCategory(cat).WhereElementIsNotElementType().GetElementCount();
            }
            links.Add(new{id=link.UniqueId,elementId=link.Id.Value.ToString(),name=link.Name,document=linked?.Title,loaded=linked!=null,counts});
            skipped.Add(new{id=link.UniqueId,elementId=link.Id.Value.ToString(),category="OST_RvtLinks",kind="linked model",mark=(string?)null,name=link.Name,
                reason=linked==null ? "linked model not loaded: contents not captured" : "linked model: counted per link, contents not captured"});
        }
        return new{categories,links,skipped,diagnostics=diagnostics3d};
    }
}

[Autodesk.Revit.Attributes.Transaction(Autodesk.Revit.Attributes.TransactionMode.ReadOnly)]
public class CaptureCommand : IExternalCommand
{
    public Result Execute(ExternalCommandData commandData, ref string message, ElementSet elements)
    {
        if (string.IsNullOrEmpty(App.SessionRoot)) { message = "Start Revit with the connector session configuration."; return Result.Failed; }
        App.WriteCapture(commandData.Application.ActiveUIDocument.Document, "manual");
        return Result.Succeeded;
    }
}
