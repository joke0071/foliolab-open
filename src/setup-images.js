// A single separator followed by three digits has two plausible readings.
// Withhold it from numeric fields until the user supplies an explicit value.
export const ambiguousNumber=value=>/^[1-9]\d{0,2}[.,]\d{3}$/.test(value);

export async function rasterImage(file){
 if(!file.size||file.size>12000000)return false;
 const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
 return (file.type==='image/png'&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x))||
  (file.type==='image/jpeg'&&b[0]===255&&b[1]===216&&b[2]===255)||
  (file.type==='image/webp'&&String.fromCharCode(...b.slice(0,4),...b.slice(8))==='RIFFWEBP');
}
