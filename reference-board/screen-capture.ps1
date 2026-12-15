param([Parameter(Mandatory=$true)][string]$Directory)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;
public sealed class FieldCaptureOverlay : Form {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    public static void EnableDpi() { try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); } }
    readonly Bitmap desktop;
    Point origin;
    bool selecting;
    public Rectangle Selection { get; private set; }
    public bool Accepted { get; private set; }
    public FieldCaptureOverlay(Bitmap image, Rectangle bounds) {
        desktop=image; AutoScaleMode=AutoScaleMode.None; FormBorderStyle=FormBorderStyle.None;
        StartPosition=FormStartPosition.Manual; Bounds=bounds; TopMost=true;
        KeyPreview=true; Cursor=Cursors.Cross; ShowInTaskbar=false;
        SetStyle(ControlStyles.AllPaintingInWmPaint|ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer,true);
        Text="截图选区 · 拖动框选，Esc 或右键取消";
    }
    protected override void OnShown(EventArgs e) { base.OnShown(e); Activate(); Focus(); }
    protected override void OnKeyDown(KeyEventArgs e) { if(e.KeyCode==Keys.Escape){e.Handled=true;Close();} base.OnKeyDown(e); }
    Point Clamp(Point p) { return new Point(Math.Max(0,Math.Min(desktop.Width,p.X)),Math.Max(0,Math.Min(desktop.Height,p.Y))); }
    void UpdateSelection(Point p) { p=Clamp(p); Selection=Rectangle.FromLTRB(Math.Min(origin.X,p.X),Math.Min(origin.Y,p.Y),Math.Max(origin.X,p.X),Math.Max(origin.Y,p.Y)); Invalidate(); Update(); }
    protected override void OnMouseDown(MouseEventArgs e) {
        base.OnMouseDown(e); if(e.Button==MouseButtons.Right){Close();return;}
        if(e.Button!=MouseButtons.Left)return;origin=Clamp(e.Location);selecting=true;Capture=true;UpdateSelection(e.Location);
    }
    protected override void OnMouseMove(MouseEventArgs e) { base.OnMouseMove(e); if(selecting)UpdateSelection(e.Location); }
    protected override void OnMouseUp(MouseEventArgs e) {
        base.OnMouseUp(e);if(e.Button!=MouseButtons.Left||!selecting)return;
        UpdateSelection(e.Location);selecting=false;Capture=false;
        if(Selection.Width>2&&Selection.Height>2){Accepted=true;Close();}else{Selection=Rectangle.Empty;Invalidate();}
    }
    protected override void OnPaint(PaintEventArgs e) {
        e.Graphics.DrawImageUnscaled(desktop,0,0);
        using(var shade=new SolidBrush(Color.FromArgb(105,0,0,0)))e.Graphics.FillRectangle(shade,ClientRectangle);
        if(Selection.Width>0&&Selection.Height>0){
            e.Graphics.DrawImage(desktop,Selection,Selection,GraphicsUnit.Pixel);
            using(var outer=new Pen(Color.Black,4))e.Graphics.DrawRectangle(outer,Selection);
            using(var line=new Pen(Color.FromArgb(255,242,90,166),2))e.Graphics.DrawRectangle(line,Selection);
        }
        string hint=selecting?Selection.Width+" × "+Selection.Height+" px · 松开截图":"拖动框选 · Esc / 右键取消";
        var size=TextRenderer.MeasureText(hint,Font);
        int x=selecting?Math.Min(Selection.Left,ClientSize.Width-size.Width-16):24;
        int y=selecting?Math.Max(4,Selection.Top-size.Height-16):24;
        var label=new Rectangle(Math.Max(4,x),y,size.Width+12,size.Height+8);
        using(var brush=new SolidBrush(Color.FromArgb(225,30,24,33)))e.Graphics.FillRectangle(brush,label);
        TextRenderer.DrawText(e.Graphics,hint,Font,new Point(label.X+6,label.Y+4),Color.White);
    }
}
"@
[FieldCaptureOverlay]::EnableDpi()
$bounds=[Windows.Forms.SystemInformation]::VirtualScreen
$bitmap=New-Object Drawing.Bitmap($bounds.Width,$bounds.Height)
$form=$null
try {
  $graphics=[Drawing.Graphics]::FromImage($bitmap)
  try {$graphics.CopyFromScreen($bounds.Location,[Drawing.Point]::Empty,$bounds.Size)} finally {$graphics.Dispose()}
  $form=New-Object FieldCaptureOverlay($bitmap,$bounds)
  [void]$form.ShowDialog()
  if($form.Accepted){
    $crop=$bitmap.Clone($form.Selection,$bitmap.PixelFormat)
    $stream=New-Object IO.MemoryStream
    try {
      $crop.Save($stream,[Drawing.Imaging.ImageFormat]::Png);$bytes=$stream.ToArray()
      $sha=[Security.Cryptography.SHA256]::Create()
      try {$name=([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLower()+'.png'} finally {$sha.Dispose()}
      [IO.File]::WriteAllBytes((Join-Path $Directory $name),$bytes);[Console]::WriteLine($name)
    } finally {$crop.Dispose();$stream.Dispose()}
  }
} finally {if($form){$form.Dispose()};$bitmap.Dispose()}
