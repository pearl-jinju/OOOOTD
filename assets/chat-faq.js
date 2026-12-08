export const CHAT_FAQ=[
 {
  id:'photo',question:'옷 사진은 어떻게 등록해?',test:/(?:사진|촬영).*(?:등록|올리|찍는|업로드).*(?:어떻|방법|할 수)|(?:옷\s*사진은?\s*)어떻게\s*(?:등록|올|찍)/,
  answer:'내 옷장에서 카메라로 찍거나 앨범에서 사진을 골라주세요. 자동으로 분류·색상·계절·용도를 제안해요. 이름과 확인이 필요한 항목을 검토한 뒤 등록할 수 있어요.',
  target:['내 옷장','closetTab','private-title']
 },
 {
  id:'forecast',question:'다른 지역 날씨는 어떻게 봐?',test:/(?:날씨|지역).*(?:어떻|바꾸는\s*법|변경\s*방법|어디서).*(?:선택|바꿔|변경|봐|보)|(?:날씨|지역).*(?:바꾸는\s*법|변경\s*방법)/,
  answer:'날씨 영역에서 지역과 날짜를 고르면 해당 예보로 코디를 다시 계산해요. 위치 권한을 주면 가장 가까운 지원 지역을 먼저 선택해요.'
 },
 {
  id:'outfit-save',question:'룩북을 어떻게 저장해?',test:/(?:코디|룩북).*(?:어떻|어디서).*(?:저장|찜)|(?:코디|룩북).*(?:저장|찜).*(?:방법|어떻)/,
  answer:'룩북의 이미지 저장 버튼을 누르면 이미지 파일을 받을 수 있어요. 다음에도 사이트에서 보려면 코디 찜을 사용하세요. 채팅에서 요청하면 저장 대상을 확인한 뒤 찜 목록에 담아요.',
  target:['룩북','recommendTab','lookbook-day-title']
 },
 {
  id:'guest',question:'로그인 없이 체험할 수 있어?',test:/(?:게스트\s*모드|로그인\s*없이|비회원).*(?:체험|써\s*볼|쓸\s*수|무엇|뭐|가능|어떻)/,
  answer:'홈페이지에 로그인 없이 둘러볼 수 있는 게스트 모드가 있어요. 게스트 모드를 켜면 룩북의 전체 코디를 볼 수 있어요.'
 }
];

export function answerChatFaq(question){
 const text=String(question??'').normalize('NFKC').trim();
 return CHAT_FAQ.find(({test})=>test.test(text))??null;
}
