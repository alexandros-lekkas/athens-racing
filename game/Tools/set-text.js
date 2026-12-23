// Text that changes while driving. `textContent=` swaps the text node, and the
// page's :has() rules answer that by restyling every element (2.5 to 3 ms on a
// change of speed). Writing into the node that is there restyles nothing. To
// and from empty the node is swapped, as the :empty rules need.
export function setText(el,text){
 const node=el.firstChild;
 if(node?.nodeType===3&&!node.nextSibling&&node.data&&text){if(node.data!==text)node.data=text;}
 else if(el.textContent!==text)el.textContent=text;
}
