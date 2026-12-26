// Common synthetic assignments for the five-provider browser checks.
export async function assignOriginals(page,f){
  await page.locator('[data-shared-btc=wallet]').selectOption('wallet');await page.locator('[data-shared-btc=funding]').check();await page.locator('[data-shared-btc=partial]').check();
  for(const k of ['kraken','bitpanda'])await page.locator('[data-shared='+k+'] details>summary').first().click();
  for(const [key,id]of Object.entries(f.kr.assignments))await page.locator('[data-kraken-binding="'+key+'"]').selectOption(id);
  await page.locator('[data-kraken=opening]').check();
  for(const [key,id]of Object.entries(f.bp.assignments)){await page.locator('[data-bitpanda-binding="'+key+'"]').selectOption(id);await page.locator('[data-bitpanda-closing="'+key+'"]').fill(f.bp.options.expectedClosing[id]);}
  for(const [id,mode]of Object.entries(f.bp.options.feeModes))await page.locator('[data-bitpanda-fee="'+id+'"]').selectOption(mode);
  await page.locator('[data-bitpanda=net]').check();await page.locator('[data-bitpanda=opening]').check();
  for(const c of await page.locator('[data-flatex-binding-account]').evaluateAll(es=>es.map(e=>({index:e.dataset.flatexBindingAccount,type:e.closest('fieldset').querySelector('legend').textContent})))){const id=c.type.startsWith('Depot')?'d':'c';await page.locator('#flatexBindingAccount-'+c.index).selectOption(id);await page.locator('#flatexBindingConfirm-'+c.index).check();}
  await page.locator('[data-shared-flatex=mode]').selectOption('net-backfill');await page.locator('[data-shared-flatex=all]').click();await page.locator('[data-shared-flatex=date]').fill('1999-01-01');await page.locator('[data-shared-flatex=date]').dispatchEvent('change');await page.locator('[data-shared-flatex=opening]').check();
  for(const [id,start,end]of [['etf','0','2'],['cash','100','78.25']]){await page.locator('[data-shared-start='+id+']').fill(start);await page.locator('[data-shared-end='+id+']').fill(end);}
  await page.locator('[data-shared-flatex=closing]').check();
}
export async function simulateOriginals(page){
  await page.locator('[data-kraken=simulate]').click();await page.locator('[data-kraken=approve]').check();await page.locator('[data-bitpanda=simulate]').click();await page.locator('[data-bitpanda=approve]').check();
  await page.locator('[data-shared=simulate]').click();await page.locator('[data-shared=status]').filter({hasText:/Gesamter Import geprüft|Alle gewählten Quellen bereits/}).waitFor().catch(async e=>{throw Error(e.message+' '+await page.locator('[data-shared=status]').innerText());});
}
