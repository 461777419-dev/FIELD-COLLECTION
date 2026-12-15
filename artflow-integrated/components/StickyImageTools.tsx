import React,{useState,useRef,useEffect} from 'react';
import {createPortal} from 'react-dom';
import {ScanLine,ChevronDown} from 'lucide-react';
import {ToolSettingsPopover} from './ToolSettingsPopover';
import type {Board,Element} from '../types';
import {commitCanvasOperation} from '../utils/operationHistory';
type Props={boardId:string;elements:Element[];selectedIds:string[];disabled:boolean;setBoards:React.Dispatch<React.SetStateAction<Board[]>>};
function desktopInvoke(){const host=window as any,parent=window.parent as any;return host.__TAURI__?.core?.invoke||parent.__TAURI__?.core?.invoke;}
export function StickyImageTools(props:Props){
  const [host,setHost]=useState<HTMLElement|null>(null),[menu,setMenu]=useState<{x:number;y:number}|null>(null);
  const anchor=useRef<HTMLButtonElement>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');const running=useRef(false),latest=useRef(props);latest.current=props;
  const invoke=desktopInvoke();
  useEffect(()=>{const update=()=>setHost(document.getElementById('atlas-sticky-tools-host'));update();const observer=new MutationObserver(update);observer.observe(document.getElementById('root')||document.body,{childList:true,subtree:true});return()=>observer.disconnect();},[]);
  useEffect(()=>{
    if(!invoke)return;const channel=new BroadcastChannel('atlas-sticky-images'),seen=new Set<string>();
    channel.onmessage=({data})=>{const current=latest.current;if(data?.type!=='add'||data.board!==current.boardId||seen.has(data.request)||typeof data.request!=='string'||!/^\/board-media\/[a-f0-9]{64}\.png$/.test(data.href)||!Number.isFinite(data.width)||data.width<=0||!Number.isFinite(data.height)||data.height<=0)return;
      seen.add(data.request);const element:Element={id:crypto.randomUUID(),type:'image',name:'悬浮贴图',x:0,y:0,width:data.width,height:data.height,href:data.href,originalHref:data.href,mimeType:'image/png'};current.setBoards(boards=>boards.map(board=>{if(board.id!==data.board)return board;const elements=[...board.elements,element];return {...board,elements,...commitCanvasOperation(board.operationHistory,board.operationHistoryIndex,board.elements,elements)};}));channel.postMessage({type:'added',request:data.request});
    };return()=>channel.close();
  },[!!invoke]);
  const run=async(capture:boolean)=>{setMenu(null);if(running.current||!invoke)return;running.current=true;setBusy(true);setNotice('');try{
    if(capture){await invoke('capture_sticky_image',{board:props.boardId});return;}
    const images=props.elements.filter(element=>element.type==='image'&&props.selectedIds.includes(element.id));
    if(!images.length)throw Error('请先选中画板图片');if(images.length>10)throw Error('一次最多悬浮 10 张图片');
    for(const image of images){if(image.type!=='image')continue;
      const source=await fetch(image.originalHref||image.href);if(!source.ok)throw Error('图片读取失败');const bitmap=await createImageBitmap(await source.blob());
      try{if(bitmap.width*bitmap.height>64000000)throw Error('图片尺寸过大，请使用截图贴图');const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d')!.drawImage(bitmap,0,0);const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('图片转换失败')),'image/png'));const response=await fetch('/api/board/media',{method:'POST',headers:{'Content-Type':'image/png'},body:blob});if(!response.ok)throw Error('贴图素材保存失败');const {url}=await response.json();await invoke('open_sticky_image',{name:url.split('/').pop(),board:props.boardId});}finally{bitmap.close();}
    }
  }catch(error){setNotice(error instanceof Error?error.message:String(error));}finally{running.current=false;setBusy(false);}};
  if(!host)return null;
  return <>{createPortal(<button ref={anchor} data-bp-tool-button="" aria-label="悬浮截图" aria-haspopup="dialog" aria-expanded={!!menu} disabled={!invoke||props.disabled||busy} title={!invoke?'悬浮截图仅桌面版可用':busy?'正在创建悬浮截图…':'悬浮截图'} className="relative flex h-10 w-10 items-center justify-center rounded-[10px] text-[var(--ui-text)] hover:bg-[var(--ui-hover)] disabled:opacity-40" onClick={()=>{const rect=anchor.current!.getBoundingClientRect();setMenu(menu?null:{x:rect.right+8,y:rect.top});}}><ScanLine size={24}/><ChevronDown size={10} className="absolute bottom-0 right-0"/></button>,host)}{menu&&createPortal(<ToolSettingsPopover x={menu.x} y={menu.y} title="悬浮截图" onClose={()=>setMenu(null)} anchorRef={anchor}><div className="flex flex-col gap-2"><button className="rounded-xl p-3 text-left hover:bg-[var(--ui-hover)]" onClick={()=>void run(true)}>截图<small className="block opacity-60">框选屏幕区域，Esc 取消</small></button><button className="rounded-xl p-3 text-left hover:bg-[var(--ui-hover)]" onClick={()=>void run(false)}>选中<small className="block opacity-60">将已选图片悬浮到桌面</small></button></div></ToolSettingsPopover>,document.getElementById('root')||document.body)}{notice&&createPortal(<div role="status" className="fixed bottom-20 left-20 z-[100] rounded-xl border bg-[var(--ui-bg-color)] p-3 text-[var(--ui-text)]">{notice}<button className="ml-4" aria-label="关闭悬浮截图提示" onClick={()=>setNotice('')}>×</button></div>,document.getElementById('root')||document.body)}</>;
}
