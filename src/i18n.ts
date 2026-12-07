/**
 * v1.2 多语言：en / ja / ko / zh-Hant / zh-Hans
 * 以英文原文为 key，查不到就显示英文。
 * iOS 端需在 Info.plist 的 CFBundleLocalizations 声明这些语言，WKWebView 的 navigator.language 才会跟随系统语言。
 */
export type Lang = 'en' | 'ja' | 'ko' | 'zh-Hant' | 'zh-Hans';

export function detectLang(): Lang {
    const raw = (typeof navigator !== 'undefined' ? (navigator.languages?.[0] || navigator.language) : 'en') || 'en';
    const l = raw.toLowerCase();
    if (l.startsWith('ja')) return 'ja';
    if (l.startsWith('ko')) return 'ko';
    if (l.startsWith('zh')) {
        if (l.includes('hant') || l.includes('-tw') || l.includes('-hk') || l.includes('-mo')) return 'zh-Hant';
        return 'zh-Hans';
    }
    return 'en';
}

export const LANG: Lang = detectLang();

type Dict = Record<string, [ja: string, ko: string, hant: string, hans: string]>;

const D: Dict = {
    // v1.2 弹球：选球 / 关卡形状
    'Choose your ball': ['ボールを選ぶ', '공 선택', '選擇彈珠', '选择弹珠'],
    'Clear level': ['クリア：ステージ', '클리어: 스테이지', '通關第', '通关第'],
    'New ball unlocked!': ['新しいボール解放！', '새 공 해금!', '解鎖新彈珠！', '解锁新弹珠！'],
    'Star Ball': ['スターボール', '스타 볼', '星星球', '星星球'],
    'Fire Ball': ['ファイアボール', '파이어 볼', '火焰球', '火焰球'],
    'Ice Ball': ['アイスボール', '아이스 볼', '冰霜球', '冰霜球'],
    'Thunder Ball': ['サンダーボール', '썬더 볼', '雷電球', '雷电球'],
    'Comet Ball': ['コメットボール', '혜성 볼', '彗星球', '彗星球'],
    'Splits and merges': ['分裂して合体', '분열하고 합체', '分裂又合體', '分裂又合体'],
    'Bricks it breaks explode': ['壊したブロックが爆発', '부순 블록이 폭발', '打碎的磚會爆炸', '打碎的砖会爆炸'],
    'Freezes enemies': ['敵を凍らせる', '적을 얼림', '凍住敵人', '冻住敌人'],
    'Lightning chains to 3 bricks': ['稲妻が3ブロックに連鎖', '번개가 3블록 연쇄', '閃電連鎖 3 塊磚', '闪电连锁 3 块砖'],
    'Smashes straight through': ['一直線に貫通', '일직선 관통', '一路直穿', '一路直穿'],
    'Open Sky': ['オープン', '오픈', '開闊', '开阔'],
    'One Way In': ['一本道', '외길', '唯一入口', '唯一入口'],
    'Twin Gates': ['ツインゲート', '쌍둥이 문', '雙門', '双门'],
    'Pillars': ['柱の森', '기둥 숲', '柱陣', '柱阵'],
    'Fortress': ['要塞', '요새', '鋼鐵城堡', '钢铁城堡'],
    'Funnel': ['じょうご', '깔때기', '漏斗', '漏斗'],
    'Zigzag': ['ジグザグ', '지그재그', '之字形', '之字形'],
    'Diamond': ['ダイヤ', '다이아', '菱形', '菱形'],
    'Double Wall': ['二重の壁', '이중 벽', '雙重城牆', '双重城墙'],
    'Checker': ['チェッカー', '체커', '棋盤', '棋盘'],
    'Spiral': ['うずまき', '나선', '螺旋', '螺旋'],
    'Needle': ['針の穴', '바늘구멍', '穿針', '穿针'],
    'Home': ['ホーム', '홈', '首頁', '首页'],
    'Gallery': ['ギャラリー', '갤러리', '圖鑑', '图鉴'],
    'My': ['マイ', '내 정보', '我的', '我的'],
    'Settings': ['設定', '설정', '設定', '设置'],
    'Line': ['ライン', '라인', '劃線', '划线'],
    'Reveal': ['リビール', '리빌', '解鎖', '解锁'],
    'Premium Art Collection': ['イラストコレクション', '일러스트 컬렉션', '美圖收藏', '美图收藏'],
    'Classic Mode': ['陣取りモード', '땅따먹기 모드', '圈地模式', '圈地模式'],
    'Draw lines to clear the fog and reveal the hidden artworks.': ['線を引いて霧を晴らし、隠れたイラストを見つけよう。', '선을 그어 안개를 걷고 숨은 그림을 찾아보세요.', '劃線驅散迷霧，解鎖隱藏的美圖。', '划线驱散迷雾，解锁隐藏的美图。'],
    'Play Line Reveal': ['プレイ', '플레이', '開始遊戲', '开始游戏'],
    'Pinball Reveal': ['ボール崩し', '볼 브레이커', '彈球解鎖', '弹球解锁'],
    'PINBALL REVEAL': ['ボール崩し', '볼 브레이커', '彈球解鎖', '弹球解锁'],
    'Break blocks. Uncover beauty. Classic arcade meets art collection.': ['ボールが分裂して増える！モザイクを壊してイラストを解放。', '공이 계속 늘어나요! 모자이크를 깨고 그림을 해금하세요.', '球越彈越多！打碎馬賽克，解鎖整張美圖。', '球越弹越多！打碎马赛克，解锁整张美图。'],
    'Break Blocks. Uncover Beauty.': ['モザイクを壊せ！', '모자이크를 깨라!', '打碎馬賽克！', '打碎马赛克！'],
    'Play Pinball Reveal': ['プレイ', '플레이', '開始遊戲', '开始游戏'],
    'Jigsaw Mode': ['ジグソーパズル', '직소 퍼즐', '拼圖模式', '拼图模式'],
    'Piece together the artworks in a relaxing puzzle mode.': ['のんびりパズルでイラストを完成させよう。', '편안하게 퍼즐을 맞춰 그림을 완성하세요.', '輕鬆拼回完整的美圖。', '轻松拼回完整的美图。'],
    'Play Jigsaw Mode': ['プレイ', '플레이', '開始遊戲', '开始游戏'],
    'Match-3 Mode': ['マッチ3', '매치3', '消除模式', '消除模式'],
    'Classic match-3 fun! Clear objectives to unlock exclusive art.': ['つなげて消して、限定イラストを解放！', '연결해서 없애고 한정 그림을 해금!', '連線消除，解鎖限定美圖！', '连线消除，解锁限定美图！'],
    'Play Match-3': ['プレイ', '플레이', '開始遊戲', '开始游戏'],
    'NEW': ['NEW', 'NEW', '新', '新'],
    'Art Chapters': ['チャプター', '챕터', '章節', '章节'],
    'Progress': ['進行度', '진행도', '進度', '进度'],
    'Select Artwork': ['イラストを選択', '그림 선택', '選擇美圖', '选择美图'],
    'Select Level': ['ステージ選択', '스테이지 선택', '選擇關卡', '选择关卡'],
    'Swipe right to go back': ['右にスワイプで戻る', '오른쪽으로 밀어 뒤로', '右滑返回', '右滑返回'],
    '● EASY': ['● かんたん', '● 쉬움', '● 簡單', '● 简单'],
    '● MEDIUM': ['● ふつう', '● 보통', '● 普通', '● 普通'],
    '● HARD': ['● むずかしい', '● 어려움', '● 困難', '● 困难'],
    '● EXPERT': ['● 達人', '● 달인', '● 專家', '● 专家'],
    'Fragments': ['かけら', '조각', '碎片', '碎片'],
    'Locked': ['ロック中', '잠김', '未解鎖', '未解锁'],
    'UNLOCKED': ['解放済み', '해금됨', '已解鎖', '已解锁'],
    'Collection': ['コレクション', '컬렉션', '收藏', '收藏'],
    '← Back': ['← 戻る', '← 뒤로', '← 返回', '← 返回'],
    'Exit': ['終了', '나가기', '離開', '离开'],
    'Exit Game?': ['ゲームを終了しますか？', '게임을 나갈까요?', '離開遊戲？', '离开游戏？'],
    'Are you sure to exit the game?': ['本当に終了しますか？', '정말 나가시겠어요?', '確定要離開嗎？', '确定要离开吗？'],
    'Yes': ['はい', '네', '是', '是'],
    'No': ['いいえ', '아니요', '否', '否'],
    'YES': ['はい', '네', '是', '是'],
    'CONNECT TWO': ['つなげて消そう', '연결해서 없애기', '連線消除', '连线消除'],
    'GAME OVER': ['ゲームオーバー', '게임 오버', '遊戲結束', '游戏结束'],
    'Try Again': ['もう一度', '다시 하기', '再試一次', '再试一次'],
    'Puzzle Solve': ['パズル', '퍼즐', '拼圖', '拼图'],
    'Masterpiece!': ['完成！', '완성!', '完成！', '完成！'],
    'Puzzle Completed': ['パズル完成', '퍼즐 완성', '拼圖完成', '拼图完成'],
    'YOU LOSE': ['ざんねん', '아쉬워요', '失敗了', '失败了'],
    'The spirits blocked the reveal.': ['スライムに邪魔された！', '슬라임에게 막혔어요!', '被史萊姆擋住了！', '被史莱姆挡住了！'],
    'Quit to Menu': ['メニューへ', '메뉴로', '返回選單', '返回菜单'],
    'Victory': ['クリア', '클리어', '過關', '过关'],
    'UNVEILED!': ['解放！', '해금!', '解鎖成功！', '解锁成功！'],
    'Area Revealed': ['解放した面積', '해금한 면적', '解鎖面積', '解锁面积'],
    'Next Artwork': ['次のイラスト', '다음 그림', '下一張', '下一张'],
    'Replay': ['もう一度', '다시 하기', '重玩', '重玩'],
    'Sector Cleared': ['エリアクリア', '구역 클리어', '區域完成', '区域完成'],
    'Congrats!': ['おめでとう！', '축하해요!', '恭喜！', '恭喜！'],
    'You passed all levels!': ['全ステージクリア！', '모든 스테이지 클리어!', '全部關卡完成！', '全部关卡完成！'],
    'Restart from Chapter 1?': ['チャプター1からやり直しますか？', '챕터 1부터 다시 할까요?', '從第 1 章重新開始？', '从第 1 章重新开始？'],
    'NO (Return to Home)': ['いいえ（ホームへ）', '아니요 (홈으로)', '否（返回首頁）', '否（返回首页）'],
    'REVEAL': ['解放', '해금', '解鎖', '解锁'],
    'ART GALLERY': ['ギャラリー', '갤러리', '美圖圖鑑', '美图图鉴'],
    'BATCH SAVE': ['まとめて保存', '일괄 저장', '批次儲存', '批量保存'],
    'Batch Save': ['まとめて保存', '일괄 저장', '批次儲存', '批量保存'],
    'Saved to Album': ['アルバムに保存しました', '앨범에 저장됨', '已存到相簿', '已保存到相册'],
    'Tap to go back': ['タップで戻る', '탭하여 뒤로', '點擊返回', '点击返回'],
    'WALLPAPER PREVIEW': ['壁紙プレビュー', '배경화면 미리보기', '桌布預覽', '壁纸预览'],
    'Wallpapers': ['壁紙', '배경화면', '桌布', '壁纸'],
    'Close': ['閉じる', '닫기', '關閉', '关闭'],
    'Premium Collection': ['コレクション', '컬렉션', '收藏', '收藏'],
    'No artworks revealed yet': ['まだ解放したイラストがありません', '아직 해금한 그림이 없어요', '還沒有解鎖任何美圖', '还没有解锁任何美图'],
    'Player Profile': ['プロフィール', '프로필', '個人資料', '个人资料'],
    'Global Progress': ['全体の進行度', '전체 진행도', '總進度', '总进度'],
    'Achievements': ['実績', '업적', '成就', '成就'],
    'Audio & Feedback': ['サウンドと振動', '소리 및 진동', '聲音與震動', '声音与震动'],
    'Background Music': ['BGM', '배경 음악', '背景音樂', '背景音乐'],
    'Match-3 Sound': ['マッチ3の効果音', '매치3 효과음', '消除音效', '消除音效'],
    'Haptic Feedback': ['振動', '진동', '震動回饋', '震动反馈'],
    'Game Mechanics (Classic)': ['ゲーム設定（陣取り）', '게임 설정 (땅따먹기)', '遊戲設定（圈地）', '游戏设置（圈地）'],
    'Spirit Speed': ['スライムの速さ', '슬라임 속도', '史萊姆速度', '史莱姆速度'],
    'Fog Density': ['霧の濃さ', '안개 농도', '迷霧濃度', '迷雾浓度'],
    'Visuals': ['見た目', '화면', '畫面', '画面'],
    'Line Color': ['線の色', '선 색상', '線條顏色', '线条颜色'],
    'Reset All Progress': ['すべてのデータをリセット', '모든 진행 초기화', '重置全部進度', '重置全部进度'],
    'Watch ad: retry with +3 ❤': ['広告を見て ❤+3 でリトライ', '광고 보고 ❤+3 재도전', '看廣告 ❤+3 再挑戰', '看广告 ❤+3 再挑战'],
    'Use a revive': ['ライフを使う', '생명 사용', '使用復活', '使用复活'],
    '10 revives': ['ライフ10回', '생명 10개', '復活 10 次', '复活 10 次'],
    'VIP Pass': ['VIPパス', 'VIP 패스', 'VIP 通行證', 'VIP 通行证'],
    'No ads · every artwork unlocked · 10 revives': ['広告なし・全イラスト解放・ライフ10回', '광고 제거 · 모든 그림 해금 · 생명 10개', '免廣告・全部美圖解鎖・復活 10 次', '免广告・全部美图解锁・复活 10 次'],
    'Remove Ads': ['広告を削除', '광고 제거', '移除廣告', '移除广告'],
    'Restore Purchases': ['購入を復元', '구매 복원', '恢復購買', '恢复购买'],
    'Shop': ['ショップ', '상점', '商店', '商店'],
    'VIP active': ['VIP 有効', 'VIP 활성', 'VIP 已啟用', 'VIP 已启用'],
    'Chapter': ['チャプター', '챕터', '章節', '章节'],
    'All': ['すべて', '전체', '全部', '全部'],
    'Christmas': ['クリスマス', '크리스마스', '聖誕', '圣诞'],
    'Zodiac': ['星座', '별자리', '星座', '星座'],
    'Magical': ['魔法少女', '마법소녀', '魔法少女', '魔法少女'],
    'Pets': ['ペット', '펫', '萌寵', '萌宠'],
    'Winter Christmas': ['冬のクリスマス', '겨울 크리스마스', '聖誕冬日', '圣诞冬日'],
    'Zodiac Girls': ['星座ガールズ', '별자리 소녀', '十二星座', '十二星座'],
    'Magical Girls': ['魔法少女', '마법소녀', '魔法少女', '魔法少女'],
    'Cute Pets': ['もふもふペット', '귀여운 펫', '萌寵夥伴', '萌宠伙伴'],
    'Snow, gifts and cocoa. A cozy start.': ['雪とプレゼントとココア。ほっこりスタート。', '눈, 선물, 코코아. 포근한 시작.', '雪花、禮物和熱可可，溫暖開局。', '雪花、礼物和热可可，温暖开局。'],
    'Find your star sign!': ['あなたの星座を見つけよう！', '내 별자리를 찾아보세요!', '找到你的星座！', '找到你的星座！'],
    'Wands, witches and fairy magic.': ['ステッキ、魔女、妖精の魔法。', '요술봉, 마녀, 요정 마법.', '魔杖、小魔女和精靈魔法。', '魔杖、小魔女和精灵魔法。'],
    'Puppies, kittens and fluffy friends.': ['子犬に子猫、もふもふの仲間たち。', '강아지, 고양이, 복슬복슬 친구들.', '小狗小貓和毛茸茸的夥伴。', '小狗小猫和毛茸茸的伙伴。'],
    'TAP ANYWHERE TO CONTINUE': ['タップして続ける', '탭하여 계속', '點擊任意處繼續', '点击任意处继续'],
};

const IDX: Record<Exclude<Lang, 'en'>, number> = { ja: 0, ko: 1, 'zh-Hant': 2, 'zh-Hans': 3 };

export function t(en: string): string {
    if (LANG === 'en') return en;
    const row = D[en];
    return row ? row[IDX[LANG]] : en;
}
