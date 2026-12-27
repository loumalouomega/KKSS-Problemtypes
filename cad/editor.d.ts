import type { SimulationRequest, SimulationReply } from './storage.js';
export function simulationEditor(post:(msg:SimulationRequest)=>void, highlight:(i:number|null)=>void, ensureIds:()=>void): {
  parts(p:readonly {id?:string;name:string}[]):void;
  open(source:string):void;
  receive(msg: SimulationReply):void;
};
