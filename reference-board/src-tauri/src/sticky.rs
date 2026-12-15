use tauri::Manager;
use crate::LibraryPath;
use std::time::{SystemTime,UNIX_EPOCH};
use std::sync::atomic::{AtomicBool,Ordering};
use std::io::Read;
static CAPTURING:AtomicBool=AtomicBool::new(false);
struct CaptureGuard;
impl Drop for CaptureGuard{fn drop(&mut self){CAPTURING.store(false,Ordering::Release);}}
#[cfg(windows)]
use std::os::windows::process::CommandExt;

fn local(window:&tauri::WebviewWindow)->Result<tauri::Url,String>{
    let url=window.url().map_err(|e|e.to_string())?;
    if url.scheme()!="http"||url.host_str()!=Some("127.0.0.1"){return Err("贴图来源无效".into());}Ok(url)
}
fn valid(name:&str)->bool {name.strip_suffix(".png").map(|hash|hash.len()==64&&hash.bytes().all(|b|b.is_ascii_hexdigit())).unwrap_or(false)}
fn png_size(source:&std::path::Path)->Result<(f64,f64),String>{
    let mut header=[0u8;24];std::fs::File::open(source).and_then(|mut file|file.read_exact(&mut header)).map_err(|e|e.to_string())?;
    if &header[..8]!=b"\x89PNG\r\n\x1a\n"||&header[12..16]!=b"IHDR"{return Err("贴图格式无效".into());}
    let width=u32::from_be_bytes(header[16..20].try_into().unwrap())as f64;
    let height=u32::from_be_bytes(header[20..24].try_into().unwrap())as f64;
    if width<1.||height<1.{return Err("贴图尺寸无效".into());}Ok((width,height))
}
fn fit_size(width:f64,height:f64,max_width:f64,max_height:f64)->(f64,f64){
    let factor=(max_width/width).min(max_height/height).min(1.);
    ((width*factor).round().max(1.),(height*factor).round().max(1.))
}
fn open(app:&tauri::AppHandle,window:&tauri::WebviewWindow,library:&LibraryPath,name:&str,board:&str)->Result<(),String>{
    if !valid(name)||!library.0.join("board/media").join(name).is_file(){return Err("贴图素材无效".into());}
    let (width,height)=png_size(&library.0.join("board/media").join(name))?;
    let monitor=window.current_monitor().map_err(|e|e.to_string())?;
    let (max_width,max_height)=monitor.map(|monitor|{let size=monitor.size();let scale=monitor.scale_factor();((size.width as f64/scale*0.7).min(720.),(size.height as f64/scale*0.7).min(600.))}).unwrap_or((720.,600.));
    let (width,height)=fit_size(width,height,max_width,max_height);
    let mut url=local(window)?;url.set_path("/sticky-image.html");url.set_query(None);
    url.query_pairs_mut().append_pair("file",name).append_pair("board",board);
    let id=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e|e.to_string())?.as_nanos();
    tauri::WebviewWindowBuilder::new(app,format!("sticky-{id}"),tauri::WebviewUrl::External(url))
        .title("悬浮截图").decorations(false).shadow(false)
        .data_directory(library.0.join("webview")).always_on_top(true).inner_size(width,height).resizable(false)
        .disable_drag_drop_handler().build().map_err(|e|e.to_string())?;Ok(())
}
#[tauri::command]
pub async fn open_sticky_image(app:tauri::AppHandle,window:tauri::WebviewWindow,library:tauri::State<'_,LibraryPath>,name:String,board:String)->Result<(),String>{
    local(&window)?;
    if window.label()!="main"&&!window.label().starts_with("workspace-"){return Err("请从画板创建贴图".into());}
    open(&app,&window,&library,&name,&board)
}
#[tauri::command]
pub async fn capture_sticky_image(app:tauri::AppHandle,window:tauri::WebviewWindow,library:tauri::State<'_,LibraryPath>,board:String)->Result<(),String>{
    local(&window)?;
    if window.label()!="main"&&!window.label().starts_with("workspace-"){return Err("请从画板截图".into());}
    if CAPTURING.swap(true,Ordering::AcqRel){return Err("截图正在进行，请先完成或按 Esc 取消".into());}
    let _guard=CaptureGuard;
    let directory=library.0.join("board/media");std::fs::create_dir_all(&directory).map_err(|e|e.to_string())?;
    let script=app.path().resource_dir().map_err(|e|e.to_string())?.join("runtime/screen-capture.ps1");
    let output=tauri::async_runtime::spawn_blocking(move||{
        let mut command=std::process::Command::new("powershell.exe");
        command.args(["-NoProfile","-STA","-ExecutionPolicy","Bypass","-File"]).arg(script).arg("-Directory").arg(directory);
        #[cfg(windows)] command.creation_flags(0x08000000);
        command.output().map_err(|e|e.to_string())
    }).await.map_err(|e|e.to_string())??;
    if !output.status.success(){return Err("截图失败，请重试".into());}
    let name=String::from_utf8_lossy(&output.stdout).trim().to_string();
    if name.is_empty(){return Ok(());}open(&app,&window,&library,&name,&board)
}
#[tauri::command]
pub async fn sticky_action(window:tauri::WebviewWindow,action:String,scale:Option<f64>)->Result<(),String>{
    local(&window)?;if !window.label().starts_with("sticky-"){return Err("仅贴图窗口可用".into());}
    match action.as_str(){
        "drag"=>window.start_dragging().map_err(|e|e.to_string()),
        "close"=>window.close().map_err(|e|e.to_string()),
        "resize"=>{let factor=scale.unwrap_or(1.);if !factor.is_finite()||!(0.8..=1.25).contains(&factor){return Err("缩放无效".into());}
            let size=window.inner_size().map_err(|e|e.to_string())?;
            let mut factor=factor.min(2400./size.width as f64).min(1800./size.height as f64);
            if factor<1.&&size.width.min(size.height)<=24{return Ok(());}
            factor=factor.max(1./size.width as f64).max(1./size.height as f64);
            window.set_size(tauri::PhysicalSize::new((size.width as f64*factor).round()as u32,(size.height as f64*factor).round()as u32)).map_err(|e|e.to_string())},
        _=>Err("未知贴图操作".into())
    }
}

#[cfg(test)]
mod tests {
    use super::{valid,fit_size};
    #[test]
    fn image_window_keeps_portrait_landscape_and_thin_aspect(){
        assert_eq!(fit_size(1600.,900.,720.,600.),(720.,405.));
        assert_eq!(fit_size(900.,1600.,720.,600.),(338.,600.));
        assert_eq!(fit_size(2000.,50.,720.,600.),(720.,18.));
        assert_eq!(fit_size(80.,60.,720.,600.),(80.,60.));
    }
    #[test]
    fn only_immutable_png_names_are_accepted(){
        assert!(valid(&format!("{}.png","a".repeat(64))));
        for name in ["../secret.png","image.png","/absolute.png","a.svg",""]{assert!(!valid(name));}
        assert!(!valid(&format!("{}.png","z".repeat(64))));
    }
}
