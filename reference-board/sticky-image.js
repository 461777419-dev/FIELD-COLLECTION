(()=>{
  const params=new URLSearchParams(location.search),file=params.get('file'),board=params.get('board');
  const image=document.getElementById('image'),menu=document.getElementById('menu'),status=document.getElementById('status');
  const invoke=(command,args)=>window.__TAURI__.core.invoke(command,args);
  const report=error=>{status.textContent=error.message||String(error);};
  if(!/^[a-f0-9]{64}\.png$/.test(file||'')){report('贴图素材无效');return;}
  image.src='/board-media/'+file;
  const action=(name,scale)=>invoke('sticky_action',{action:name,scale}).catch(report);
  for(const element of [document.querySelector('main')])element.onmousedown=event=>{if(event.button===0&&!event.target.closest('button')){event.preventDefault();void action('drag');}};

  let resizing=false;
  document.onwheel=async event=>{event.preventDefault();if(resizing)return;resizing=true;try{await action('resize',event.deltaY<0?1.1:1/1.1);}finally{resizing=false;}};
  document.oncontextmenu=event=>{event.preventDefault();menu.hidden=false;};
  document.addEventListener('click',event=>{if(!event.target.closest('nav'))menu.hidden=true;});
  document.onkeydown=event=>{if(event.key==='Escape'){if(!menu.hidden)menu.hidden=true;else void action('close');}};
  menu.onclick=async event=>{
    const name=event.target.dataset.action;if(!name)return;menu.hidden=true;
    try{
      if(name==='close'){await action('close');return;}
      if(name==='save'){const link=document.createElement('a');link.href=image.src;link.download='贴图.png';link.click();return;}
      if(name==='copy'){const response=await fetch(image.src);if(!response.ok)throw Error('图片读取失败');await navigator.clipboard.write([new ClipboardItem({'image/png':await response.blob()})]);status.textContent='已复制';return;}
      if(name==='board'){
        const channel=new BroadcastChannel('atlas-sticky-images');const request=crypto.randomUUID();
        const timer=setTimeout(()=>{channel.close();status.textContent='来源画板未响应，请打开来源画板后重试';},3000);
        channel.onmessage=({data})=>{if(data.type==='added'&&data.request===request){clearTimeout(timer);channel.close();status.textContent='已添加到来源画板';}};
        channel.postMessage({type:'add',request,board,href:'/board-media/'+file,width:image.naturalWidth,height:image.naturalHeight});
      }
    }catch(error){report(error);}
  };
})();
