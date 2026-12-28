// Minimal changes from the starting configurations.
export const fixes={
  ospf:{a:45},ecmp:{c:10},asym:{a:25,b:5},static:{prefix:24,ad:125},
  rip:{upper:14},split:{mode:'poison'},eigrp:{l:1000},dual:{far:19},
  isis:{l:2,c:5},weight:{wl:150},path:{loop:false,u:2},
  rr:{rr:true,dst:true},next:{self:true},join:{west:true},rpf:{rpf:1,east:false}
}
