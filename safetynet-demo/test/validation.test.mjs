import test from 'node:test';
import assert from 'node:assert/strict';
import { id, coordinates, text } from '../server.mjs';

test('IDs stay exact beyond JavaScript’s safe integer range and reject SQL fragments',()=>{
  assert.equal(id({id:'9007199254740993'},'id'),'9007199254740993');
  for(const value of ['0','-1','1; DROP TABLE resident','9223372036854775808'])
    assert.throws(()=>id({id:value},'id'));
});
test('Coordinates are optional as a pair and reject partial or out-of-range positions',()=>{
  assert.deepEqual(coordinates({}),[null,null]);
  assert.deepEqual(coordinates({longitude:'121.095',latitude:'14.695'}),[121.095,14.695]);
  for(const body of [{longitude:121},{longitude:181,latitude:14},{longitude:121,latitude:91},{longitude:'bad',latitude:14}])
    assert.throws(()=>coordinates(body));
});
test('Required text rejects whitespace and keeps user text literal',()=>{
  assert.throws(()=>text({address:'   '},'address',100,true));
  assert.throws(()=>text({address:[]},'address',100,true));
  assert.equal(text({name:" O'Brien <script> "},'name',100,true),"O'Brien <script>");
});
