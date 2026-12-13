export function createTestFetch(){
  let cookie='';
  return async function authenticatedFetch(url,options={}){
    const send=async(address,settings={})=>{
      const response=await globalThis.fetch(address,{...settings,headers:{...settings.headers,...(cookie?{cookie}:{})}});
      const updated=response.headers.get('set-cookie');
      if(updated)cookie=updated.split(';')[0];
      return response;
    };
    const response=await send(url,options);
    if(new URL(url).pathname==='/api/session'&&response.ok&&!(await response.clone().json()).user){
      const base=new URL(url).origin;
      const credentials={username:'Tester',password:'test-password'};
      let signedIn=await send(base+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(credentials)});
      if(signedIn.status===409)signedIn=await send(base+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(credentials)});
      if(!signedIn.ok)throw new Error('Test account login failed');
      return send(url,options);
    }
    return response;
  };
}
