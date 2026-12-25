import {test,expect} from '@playwright/test'
import {rulesErrors} from '../src/lib/bounty-rules'
test('悬赏校验保留原始输入、只能加码且已发奖励不重复扣款',()=>{
  expect(rulesErrors({each:'',slots:'1'},50).each).toBeTruthy()
  expect(rulesErrors({each:'9',slots:'1'},50).each).toBeTruthy()
  expect(rulesErrors({each:'10',slots:'0'},50).slots).toBeTruthy()
  const current={each:15,slots:3,awarded:1}
  expect(rulesErrors({each:'14',slots:'3'},100,current).each).toBeTruthy()
  expect(rulesErrors({each:'15',slots:'2'},100,current).slots).toBeTruthy()
  expect(rulesErrors({each:'20',slots:'4'},100,current).debit).toBe(30)
  expect(rulesErrors({each:'20',slots:'4'},29,current).balance).toBeTruthy()
  expect(rulesErrors({each:'2147483647',slots:'2147483647'},null).balance).toBeTruthy()
})
