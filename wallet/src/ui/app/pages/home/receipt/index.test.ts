// Copyright (c) LinkU Labs, Inc.
// SPDX-License-Identifier: Apache-2.0
import { act, createElement as h, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { parseGrpcTransactionResponse } from 'rtd-typescript/grpc';
import type { WalletTransactionDetails } from 'rtd-apps-core/src/rpc/WalletRpcContext';
import type { WalletStoredReceipt } from '_src/shared/rpc/execution-journal';
import { executionFixture, sender } from '../../../../../../tests/unit/rpc/execution-fixtures';
import ReceiptPage from './index';

const m=vi.hoisted(()=>({
  details:{data:undefined as WalletTransactionDetails|null|undefined,isPending:false,isError:false,refetch:vi.fn()},
  stored:{data:null as WalletStoredReceipt|null,refetch:vi.fn()},
  indexing:{data:false,refetch:vi.fn()},
  activeAddress: '0xb' as string|null, guardLoading:false,
  local:undefined as any,
}));
vi.mock('rtd-apps-core/src/rpc/receipt-hooks',()=>({useWalletTransactionDetails:()=>m.details}));
vi.mock('rtd-apps-core/src/rpc/WalletRpcContext',()=>({useWalletRpc:()=>({state:'configured'})}));
vi.mock('_src/ui/app/hooks/useStoredTransactionReceipt',()=>({useStoredTransactionReceipt:()=>m.stored}));
vi.mock('_src/ui/app/hooks/useReceiptIndexing',()=>({useReceiptIndexing:()=>m.indexing}));
vi.mock('_src/ui/app/hooks/usePendingActivity',()=>({useLocalActivityEntry:()=>m.local}));
vi.mock('_src/ui/app/hooks/useActiveAddress',()=>({useActiveAddress:()=>m.activeAddress}));
vi.mock('_src/ui/app/hooks/useUnlockedGuard',()=>({useUnlockedGuard:()=>m.guardLoading}));
vi.mock('_src/ui/app/hooks/useExplorerLink',()=>({useExplorerLink:()=>'https://explorer.test/transaction'}));
vi.mock('_src/ui/app/i18n',()=>({useI18n:()=>({t:(key:string)=>key})}));
vi.mock('_components/alert',()=>({default:({children}:{children:ReactNode})=>h('div',{role:'alert'},children)}));
vi.mock('_components/loading',()=>({default:({children,loading}:{children:ReactNode;loading:boolean})=>loading?h('div',null,'loading'):children}));
vi.mock('_components/overlay',()=>({default:({children,title}:{children:ReactNode;title:string})=>h('section',null,h('h1',null,title),children)}));
vi.mock('_src/ui/app/components/receipt-card',()=>({ReceiptCard:()=>h('div',{'data-testid':'rich-details'},'rich-details')}));

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
beforeEach(()=>{
  m.details.data=undefined;m.details.isPending=false;m.details.isError=false;
  m.stored.data=null;m.indexing.data=false;m.activeAddress='0xb';m.guardLoading=false;m.local=undefined;
  m.details.refetch.mockReset();m.stored.refetch.mockReset();m.indexing.refetch.mockReset();
});
async function render(check:(node:HTMLElement)=>Promise<void>|void){
  const tx=await executionFixture();
  const node=document.createElement('div'),root=createRoot(node);
  try{
    await act(async()=>root.render(h(MemoryRouter,{initialEntries:[`/receipt?txdigest=${tx.digest}`],children:h(ReceiptPage)})));
    await check(node);
  }finally{await act(async()=>root.unmount());}
}
it.each([true,false])('详情服务失败时保留已确认终态%s，不改成未知或查询失败交易',async success=>{
  const tx=await executionFixture();
  m.stored.data={bindingKey:'binding',accountAddress:sender,receipt:tx.receipt(success)};
  m.details.isError=true;
  await render(async node=>{
    expect(node.textContent).toContain(success?'receipt.confirmedSuccess':'receipt.confirmedFailure');
    const transactionId=node.querySelector('[data-testid="transaction-id"]');
    expect(transactionId).not.toBeNull();
    expect(transactionId!.textContent).toContain('receipt.transactionId');
    expect(transactionId!.textContent).not.toContain(tx.digest);
    expect(node.querySelectorAll(`[data-value="${tx.digest}"]`)).toHaveLength(1);
    const toggle=transactionId!.querySelector('button') as HTMLButtonElement;
    await act(async()=>toggle.click());
    expect(transactionId!.textContent).toContain(tx.digest);
    await act(async()=>toggle.click());
    expect(transactionId!.textContent).not.toContain(tx.digest);
    expect(node.textContent).toContain('receipt.detailsUnavailable');
    expect(node.textContent).not.toContain('receipt.indexingPending');
    expect(node.textContent).not.toContain('receipt.awaitingConfirmation');
    await act(async()=>(node.querySelector('[data-testid="refresh-receipt"]') as HTMLElement).click());
    expect(m.details.refetch).toHaveBeenCalledTimes(1);expect(m.stored.refetch).toHaveBeenCalledTimes(1);
    expect(m.indexing.refetch).toHaveBeenCalledTimes(0);
  });
});
it('链上详情完整后不再用资产快照提示正在同步',async()=>{
 const tx=await executionFixture();
 m.stored.data={bindingKey:'binding',accountAddress:sender,receipt:tx.receipt()};
 const parsed=parseGrpcTransactionResponse(tx.result(),{include:{effects:true,transaction:true,bcs:true,balanceChanges:true,objectTypes:true,events:true}});
 m.details.data={bindingKey:'binding',readSessionKey:'session',source:'fullnode',transaction:parsed.Transaction!};
 await render(node=>{
  expect(node.querySelector('[data-testid="rich-details"]')).not.toBeNull();
  expect(node.textContent).not.toContain('receipt.indexingPending');
 });
});
it('仅有本地终态且资产快照确实未覆盖时才提示同步',async()=>{
 const tx=await executionFixture();
 m.stored.data={bindingKey:'binding',accountAddress:sender,receipt:tx.receipt()};
 m.details.data=null;
 await render(node=>{
  expect(node.textContent).toContain('receipt.confirmedSuccess');
  expect(node.textContent).toContain('receipt.indexingPending');
 });
});
it('链上详情未同步时展示本地已签名摘要与已完成标签',async()=>{
 const tx=await executionFixture();
 m.stored.data={bindingKey:'binding',accountAddress:sender,receipt:{...tx.receipt(),checkpoint:null}};
 m.details.data=null;
 m.local={
  digest:tx.digest,sender,status:'SUCCESS',sentAt:1_700_000_000_000,confirmedAt:null,
  summary:{
   kind:'coin',recipient:'0x'+'a'.repeat(64),recipientName:'alice.rtd',
   amount:'1.5',coinSymbol:'RTD',gasBudget:'1000',
  },
 };
 await render(node=>{
  const summary=node.querySelector('[data-testid="receipt-local-summary"]');
  expect(summary).not.toBeNull();
  expect(summary!.className).toContain('bg-gray-40');
  expect(summary!.className).not.toContain('bg-white/70');
  expect(node.textContent).toContain('receipt.localSummaryTitle');
  expect(node.textContent).toContain('receipt.localRecipient');
  expect(node.textContent).toContain('receipt.localAmount');
  expect(node.textContent).toContain('activity.complete');
  expect(node.textContent).toContain('1.5 RTD');
 });
});
it('两处都尚未找到时显示待确认，不显示成功或链上失败',async()=>{
  m.details.data=null;
  await render(node=>{
    expect(node.textContent).toContain('receipt.awaitingConfirmation');
    expect(node.textContent).not.toContain('receipt.confirmedSuccess');
    expect(node.textContent).not.toContain('receipt.confirmedFailure');
  });
});
it('富详情冲突时显示核验错误并撤下详情，保留经核验的本地终态',async()=>{
  const tx=await executionFixture();
  m.stored.data={bindingKey:'binding',accountAddress:sender,receipt:tx.receipt()};
  const parsed=parseGrpcTransactionResponse(tx.result(),{include:{effects:true,transaction:true,bcs:true,balanceChanges:true,objectTypes:true,events:true}});
  m.details.data={bindingKey:'binding',readSessionKey:'session',source:'fullnode',transaction:parsed.Transaction!};
  m.details.data.transaction.epoch='99';
  await render(node=>{
    expect(node.textContent).toContain('receipt.factMismatch');
    expect(node.textContent).toContain('receipt.confirmedSuccess');
    expect(node.querySelector('[data-testid="rich-details"]')).toBeNull();
    expect(node.textContent).not.toContain('receipt.indexingPending');
  });
});

it('冷启动账户仍在加载时保留收据地址，账户就绪后显示原交易',async()=>{
 const tx=await executionFixture();
 m.activeAddress=null;m.guardLoading=true;
 m.stored.data={bindingKey:'binding',accountAddress:sender,receipt:tx.receipt()};
 const node=document.createElement('div'),root=createRoot(node);
 function Location(){const location=useLocation();return h('output',null,location.pathname+location.search);}
 const tree=()=>h(MemoryRouter,{initialEntries:[`/receipt?txdigest=${tx.digest}`]},h(ReceiptPage),h(Location));
 try{
  await act(async()=>root.render(tree()));
  expect(node.querySelector('output')?.textContent).toBe(`/receipt?txdigest=${tx.digest}`);
  expect(node.textContent).toContain('loading');
  m.activeAddress=sender;m.guardLoading=false;
  await act(async()=>root.render(tree()));
  expect(node.querySelector('output')?.textContent).toBe(`/receipt?txdigest=${tx.digest}`);
  expect(node.textContent).toContain('receipt.confirmedSuccess');
 }finally{await act(async()=>root.unmount());}
});
