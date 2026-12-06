export type WeightCategoryId =
  | 'compensation'
  | 'benefits'
  | 'time-holidays'
  | 'workstyle-location'
  | 'job-role'
  | 'purpose-values'
  | 'growth-evaluation'
  | 'culture-company'
  | 'custom';

export interface WeightCategory {
  id: WeightCategoryId;
  label: string;
}

export interface WeightCriterion {
  id: string;
  categoryId: WeightCategoryId;
  label: string;
  description: string;
  commentPlaceholder: string;
  isCustom?: boolean;
  sortOrder?: number;
}

export interface WeightPreset {
  id: string;
  label: string;
  weights: Record<string, number>;
}

export const WEIGHT_CATEGORIES: WeightCategory[] = [
  { id: 'compensation', label: '給与・年収・手当' },
  { id: 'benefits', label: '福利厚生・雇用条件' },
  { id: 'time-holidays', label: '休日・時間・残業' },
  { id: 'workstyle-location', label: '働き方・勤務地' },
  { id: 'job-role', label: '仕事内容・役割' },
  { id: 'purpose-values', label: 'やりがい・価値観' },
  { id: 'growth-evaluation', label: '成長・評価・キャリア' },
  { id: 'culture-company', label: '職場環境・企業基盤' },
  { id: 'custom', label: '独自項目' },
];

export const DEFAULT_WEIGHT_CRITERIA: WeightCriterion[] = [
  // 1. 給与・年収・手当 (8)
  {
    id: 'base-salary',
    categoryId: 'compensation',
    label: '基本給（月給）',
    description: '毎月安定して受け取れる固定給与の水準',
    commentPlaceholder: '例：月給25万円以上・固定残業なしを希望',
  },
  {
    id: 'annual-income',
    categoryId: 'compensation',
    label: '年収総額',
    description: '賞与や各種手当を含めた1年間の総収入',
    commentPlaceholder: '例：初年度年収400万円以上を目安にしたい',
  },
  {
    id: 'bonus',
    categoryId: 'compensation',
    label: '賞与（ボーナス）',
    description: '賞与の有無・支給月数・支給実績の安定性',
    commentPlaceholder: '例：年2回・計3ヶ月分以上の実績があると安心',
  },
  {
    id: 'salary-raise',
    categoryId: 'compensation',
    label: '昇給のしやすさ',
    description: '定期昇給や成果に応じた給与アップの見込み',
    commentPlaceholder: '例：年1回の昇給機会や昇給基準が明確な会社',
  },
  {
    id: 'incentive',
    categoryId: 'compensation',
    label: 'インセンティブ・歩合',
    description: '個人の成果や業績が直接報酬に反映される仕組み',
    commentPlaceholder: '例：成果報酬よりも固定給の安定を優先したい など',
  },
  {
    id: 'housing-allowance',
    categoryId: 'compensation',
    label: '住宅手当・家賃補助',
    description: '住宅手当、家賃補助、社宅制度などの住まい支援',
    commentPlaceholder: '例：家賃補助があると生活のゆとりが増す',
  },
  {
    id: 'commute-allowance',
    categoryId: 'compensation',
    label: '交通費支給',
    description: '通勤交通費の全額支給や上限額などの条件',
    commentPlaceholder: '例：通勤交通費は全額支給を希望',
  },
  {
    id: 'qualification-allowance',
    categoryId: 'compensation',
    label: '資格・役職手当',
    description: '保有資格や担う役割に応じた追加手当の有無',
    commentPlaceholder: '例：簿記・IT系資格などの手当があると励みになる',
  },

  // 2. 福利厚生・雇用条件 (6)
  {
    id: 'employment-type',
    categoryId: 'benefits',
    label: '雇用形態（正社員等）',
    description: '正社員・無期雇用・契約社員など希望する契約形態',
    commentPlaceholder: '例：正社員での採用を最優先にしたい',
  },
  {
    id: 'retirement-benefit',
    categoryId: 'benefits',
    label: '退職金・企業年金',
    description: '退職金制度や確定拠出年金（企業型DC等）の有無',
    commentPlaceholder: '例：老後資金のため退職金制度があると望ましい',
  },
  {
    id: 'social-insurance',
    categoryId: 'benefits',
    label: '社会保険・健康支援',
    description: '社会保険完備、人間ドック補助、メンタルケア等の健康支援',
    commentPlaceholder: '例：健康診断オプションや相談窓口があると安心',
  },
  {
    id: 'family-care-support',
    categoryId: 'benefits',
    label: '育児・介護支援制度',
    description: '育休・産休・介護休業の取得実績や復職サポート',
    commentPlaceholder: '例：家族の介護や子育てと両立しやすい制度を重視',
  },
  {
    id: 'side-job',
    categoryId: 'benefits',
    label: '副業・兼業の可否',
    description: '本業以外の収入源やスキル活用が認められていること',
    commentPlaceholder: '例：将来的に副業にも挑戦できる環境だと嬉しい',
  },
  {
    id: 'rehire-senior',
    categoryId: 'benefits',
    label: '定年・再雇用制度',
    description: '年齢を重ねても長く働き続けられる雇用延長制度',
    commentPlaceholder: '例：65歳以降も希望すれば働ける環境が理想',
  },

  // 3. 休日・時間・残業 (7)
  {
    id: 'annual-holidays',
    categoryId: 'time-holidays',
    label: '年間休日数',
    description: '年間休日120日以上など年間の休日の総数',
    commentPlaceholder: '例：年間休日120日以上を基準にしたい',
  },
  {
    id: 'fixed-days-off',
    categoryId: 'time-holidays',
    label: '完全週休二日・土日祝休み',
    description: '毎週2日休みであることや、土日祝など休日の曜日固定',
    commentPlaceholder: '例：家族と休みを合わせるため土日祝休みを希望',
  },
  {
    id: 'paid-leave-rate',
    categoryId: 'time-holidays',
    label: '有給休暇の取得しやすさ',
    description: '希望するタイミングで気兼ねなく有給休暇を消化できる環境',
    commentPlaceholder: '例：有給取得率70%以上・時間単位有給があると良い',
  },
  {
    id: 'long-vacations',
    categoryId: 'time-holidays',
    label: '長期休暇（GW・夏季・年末年始）',
    description: '季節ごとのまとまった連休が取得できること',
    commentPlaceholder: '例：年末年始やお盆に帰省できる連休がほしい',
  },
  {
    id: 'low-overtime',
    categoryId: 'time-holidays',
    label: '残業の少なさ',
    description: '月平均残業時間の短さや定時退社のしやすさ',
    commentPlaceholder: '例：月平均残業20時間以内が理想',
  },
  {
    id: 'no-holiday-work',
    categoryId: 'time-holidays',
    label: '休日出勤・夜間対応の少なさ',
    description: '休日の呼び出し、シフト夜勤、緊急対応がないこと',
    commentPlaceholder: '例：休日や夜間のオンコール対応は避けたい',
  },
  {
    id: 'work-pace',
    categoryId: 'time-holidays',
    label: '業務量・ペースの適正さ',
    description: '心身に過度な負担がかからない無理のない業務負荷',
    commentPlaceholder: '例：常に追われ続けるのではなく着実に進めたい',
  },

  // 4. 働き方・勤務地 (7)
  {
    id: 'remote-work',
    categoryId: 'workstyle-location',
    label: 'リモートワーク（在宅勤務）',
    description: 'フルリモートやハイブリッド勤務の導入状況と利用しやすさ',
    commentPlaceholder: '例：週2〜3日の在宅勤務が可能だと理想的',
  },
  {
    id: 'flextime',
    categoryId: 'workstyle-location',
    label: 'フレックスタイム制',
    description: '始業・終業時刻を自分の裁量で調整できる仕組み',
    commentPlaceholder: '例：通院や用事に合わせて出退勤時間を調整したい',
  },
  {
    id: 'short-hours',
    categoryId: 'workstyle-location',
    label: '時短勤務・シフト調整',
    description: '生活リズムや家庭事情に合わせて労働時間を調整できること',
    commentPlaceholder: '例：ライフステージの変化に応じて時短も選びたい',
  },
  {
    id: 'work-area',
    categoryId: 'workstyle-location',
    label: '勤務地（希望エリア）',
    description: '希望する都道府県・市区町村で働けること',
    commentPlaceholder: '例：自宅から通いやすい希望エリア内を優先',
  },
  {
    id: 'commute-time',
    categoryId: 'workstyle-location',
    label: '通勤時間の短さ',
    description: '自宅からの移動時間・乗り換え回数・駅徒歩の短さ',
    commentPlaceholder: '例：ドアツードアで片道45分以内が希望',
  },
  {
    id: 'no-relocation',
    categoryId: 'workstyle-location',
    label: '転勤なし',
    description: '転居を伴う異動や全国転勤がないこと',
    commentPlaceholder: '例：生活拠点を変えずに長く腰を据えたい',
  },
  {
    id: 'dress-code',
    categoryId: 'workstyle-location',
    label: '服装・髪型の自由度',
    description: '私服勤務やオフィスカジュアルなど身だしなみの柔軟さ',
    commentPlaceholder: '例：スーツ必須ではなく動きやすい服装で働きたい',
  },

  // 5. 仕事内容・役割 (7)
  {
    id: 'interest-fit',
    categoryId: 'job-role',
    label: '仕事内容への興味・関心',
    description: '扱う商品・サービスや業務テーマそのものへの関心度',
    commentPlaceholder: '例：自分の関心領域に近いサービスに携わりたい',
  },
  {
    id: 'leverage-experience',
    categoryId: 'job-role',
    label: 'これまでの経験・スキルの活用',
    description: '前職までの実績や得意分野をそのまま活かせること',
    commentPlaceholder: '例：これまでの調整力・実務経験を即戦力として活かしたい',
  },
  {
    id: 'new-challenge',
    categoryId: 'job-role',
    label: '未経験分野への挑戦',
    description: '新しい職種や未経験の領域にチャレンジできる機会',
    commentPlaceholder: '例：ポテンシャル採用で新しい分野に踏み出したい',
  },
  {
    id: 'autonomy',
    categoryId: 'job-role',
    label: '裁量権・主体性',
    description: '自分の判断や工夫で仕事の進め方を決められる度合い',
    commentPlaceholder: '例：指示待ちではなく改善提案もできる立場が良い',
  },
  {
    id: 'clarity-of-role',
    categoryId: 'job-role',
    label: '業務範囲・手順の明確さ',
    description: '担当業務やマニュアルが整理されていて迷いにくいこと',
    commentPlaceholder: '例：役割分担や業務手順が明確だと安心して取り組める',
  },
  {
    id: 'customer-contact',
    categoryId: 'job-role',
    label: '顧客・社外との接点',
    description: '顧客や取引先と直接やり取りし反応を感じられること',
    commentPlaceholder: '例：お客さまから直接ありがとうと言われる仕事が好き',
  },
  {
    id: 'specialist-focus',
    categoryId: 'job-role',
    label: '専門業務への集中（黙々作業）',
    description: '対人折衝よりも分析・制作・実務作業に集中できる環境',
    commentPlaceholder: '例：自分のペースでコツコツ正確に仕上げる業務が合う',
  },

  // 6. やりがい・価値観 (6)
  {
    id: 'social-contribution',
    categoryId: 'purpose-values',
    label: '社会貢献性',
    description: '地域社会や誰かの課題解決につながっている実感',
    commentPlaceholder: '例：生活インフラや福祉など社会を支える事業に魅力を感じる',
  },
  {
    id: 'visible-impact',
    categoryId: 'purpose-values',
    label: '成果の実感・手応え',
    description: '自分の働きが数字や感謝として目に見えて返ってくること',
    commentPlaceholder: '例：努力の結果がわかりやすく表れるとやりがいを感じる',
  },
  {
    id: 'mission-alignment',
    categoryId: 'purpose-values',
    label: '企業理念・ビジョンへの共感',
    description: '会社の目指す方向性や価値観に納得して働けること',
    commentPlaceholder: '例：無理なノルマより顧客本位を大切にする理念に共感',
  },
  {
    id: 'ethics-compliance',
    categoryId: 'purpose-values',
    label: '法令遵守・誠実さ',
    description: 'コンプライアンス意識が高く胸を張って働ける企業姿勢',
    commentPlaceholder: '例：労務管理や顧客対応が誠実な会社を選びたい',
  },
  {
    id: 'work-as-means',
    categoryId: 'purpose-values',
    label: '私生活優先（仕事は割り切り）',
    description: '自己実現より生活基盤やプライベートを優先したい度合い',
    commentPlaceholder: '例：仕事は生活を支える手段として無理なく続けたい',
  },
  {
    id: 'pride-brand',
    categoryId: 'purpose-values',
    label: '企業の知名度・ブランド力',
    description: '周囲に説明しやすい知名度や社会的な信用力',
    commentPlaceholder: '例：知名度よりも働きやすさを重視する など',
  },

  // 7. 成長・評価・キャリア (6)
  {
    id: 'skill-acquisition',
    categoryId: 'growth-evaluation',
    label: '専門スキルの習得',
    description: '実務を通じて他社でも通用する専門性が身につくこと',
    commentPlaceholder: '例：DX・IT・経理など市場価値の残るスキルを磨きたい',
  },
  {
    id: 'onboarding-training',
    categoryId: 'growth-evaluation',
    label: '入社後研修・OJTの充実',
    description: '入社直後に基礎から丁寧にフォローしてもらえる導入体制',
    commentPlaceholder: '例：中途入社者向けの研修やメンター制度があると安心',
  },
  {
    id: 'certification-support',
    categoryId: 'growth-evaluation',
    label: '資格取得支援・学習補助',
    description: '受験料補助、書籍購入支援、外部講座の受講サポート',
    commentPlaceholder: '例：業務関連の資格費用を会社が補助してくれると嬉しい',
  },
  {
    id: 'fair-evaluation',
    categoryId: 'growth-evaluation',
    label: '人事評価の公平さ・透明性',
    description: 'プロセスや成果が納得感のある基準で正当に評価されること',
    commentPlaceholder: '例：好き嫌いではなく明確な基準で評価される環境',
  },
  {
    id: 'career-path',
    categoryId: 'growth-evaluation',
    label: 'キャリアパスの選択肢',
    description: '管理職・専門職・社内公募など将来の進路の幅広さ',
    commentPlaceholder: '例：マネジメントだけでなく専門職ルートもあると良い',
  },
  {
    id: 'feedback-culture',
    categoryId: 'growth-evaluation',
    label: 'フィードバック・1on1の機会',
    description: '上司や先輩から定期的な振り返りや助言を得られること',
    commentPlaceholder: '例：定期的な1on1で悩みや目標を共有できる環境',
  },

  // 8. 職場環境・企業基盤 (8)
  {
    id: 'team-collaboration',
    categoryId: 'culture-company',
    label: 'チームワーク・協力体制',
    description: '個人戦ではなく困ったときに助け合える協働的な風土',
    commentPlaceholder: '例：一人で抱え込まずチームで支え合える職場が良い',
  },
  {
    id: 'psychological-safety',
    categoryId: 'culture-company',
    label: '心理的安全性・相談しやすさ',
    description: '疑問や懸念を萎縮せずに口にできる風通しの良さ',
    commentPlaceholder: '例：わからないことを素直に質問できる空気感を重視',
  },
  {
    id: 'manager-leadership',
    categoryId: 'culture-company',
    label: '上司・マネジメントの質',
    description: '部下を尊重し適切に導いてくれる信頼できる上司の存在',
    commentPlaceholder: '例：面接で現場の上長の人柄や考え方を確認したい',
  },
  {
    id: 'diversity-age',
    categoryId: 'culture-company',
    label: '年齢・経歴の多様性',
    description: '中途入社者や幅広い年代・バックグラウンドの社員が活躍していること',
    commentPlaceholder: '例：同年代や中途入社の先輩が多く馴染みやすい職場',
  },
  {
    id: 'office-environment',
    categoryId: 'culture-company',
    label: 'オフィス設備・作業環境',
    description: '職場の清潔さ、PC・モニター等の設備、休憩スペースの快適さ',
    commentPlaceholder: '例：静かに集中できる執務スペースや休憩室があると良い',
  },
  {
    id: 'financial-stability',
    categoryId: 'culture-company',
    label: '経営基盤・財務の安定性',
    description: '景気変動に左右されにくく長期雇用が期待できる堅実さ',
    commentPlaceholder: '例：黒字経営や自己資本比率の高さなど安定感を重視',
  },
  {
    id: 'business-growth',
    categoryId: 'culture-company',
    label: '事業の成長性・将来性',
    description: '今後も需要が伸びていく市場・ビジネスモデルであること',
    commentPlaceholder: '例：10年後も必要とされ続ける事業領域を選びたい',
  },
  {
    id: 'company-size',
    categoryId: 'culture-company',
    label: '企業規模（大手／中小・ベンチャー）',
    description: '制度が整った大手か、距離が近く小回りの利く中小かの好み',
    commentPlaceholder: '例：風通しの良い中堅企業または制度が整った大手',
  },
];

export const INITIAL_WEIGHTS: Record<string, number> = Object.fromEntries(
  DEFAULT_WEIGHT_CRITERIA.map((criterion) => [criterion.id, 5])
);

const ZERO_WEIGHTS: Record<string, number> = Object.fromEntries(
  DEFAULT_WEIGHT_CRITERIA.map((criterion) => [criterion.id, 0])
);

function buildPresetWeights(overrides: Record<string, number>, base = 5): Record<string, number> {
  const result: Record<string, number> = {};
  for (const criterion of DEFAULT_WEIGHT_CRITERIA) {
    result[criterion.id] = overrides[criterion.id] ?? base;
  }
  return result;
}

export const WEIGHT_PRESETS: WeightPreset[] = [
  {
    id: 'balanced',
    label: 'バランス型（すべて5）',
    weights: { ...INITIAL_WEIGHTS },
  },
  {
    id: 'from-zero',
    label: 'ゼロから選ぶ（すべて0）',
    weights: { ...ZERO_WEIGHTS },
  },
  {
    id: 'wlb',
    label: 'ワークライフバランス重視',
    weights: buildPresetWeights(
      {
        'annual-holidays': 10,
        'fixed-days-off': 9,
        'paid-leave-rate': 9,
        'long-vacations': 8,
        'low-overtime': 10,
        'no-holiday-work': 9,
        'work-pace': 9,
        'remote-work': 9,
        flextime: 8,
        'short-hours': 8,
        'commute-time': 8,
        'no-relocation': 9,
        'family-care-support': 8,
        'work-as-means': 8,
        'psychological-safety': 8,
        incentive: 2,
        'pride-brand': 2,
      },
      5
    ),
  },
  {
    id: 'compensation',
    label: '給与・年収重視',
    weights: buildPresetWeights(
      {
        'base-salary': 10,
        'annual-income': 10,
        bonus: 9,
        'salary-raise': 9,
        incentive: 8,
        'housing-allowance': 8,
        'commute-allowance': 7,
        'qualification-allowance': 7,
        'retirement-benefit': 8,
        'employment-type': 9,
        'fair-evaluation': 9,
        'financial-stability': 8,
        'business-growth': 8,
        'dress-code': 3,
        'work-as-means': 3,
      },
      5
    ),
  },
  {
    id: 'growth',
    label: 'やりがい・成長重視',
    weights: buildPresetWeights(
      {
        'interest-fit': 10,
        'leverage-experience': 8,
        'new-challenge': 9,
        autonomy: 9,
        'social-contribution': 8,
        'visible-impact': 9,
        'mission-alignment': 8,
        'skill-acquisition': 10,
        'onboarding-training': 8,
        'certification-support': 8,
        'fair-evaluation': 9,
        'career-path': 9,
        'feedback-culture': 8,
        'business-growth': 8,
        'work-as-means': 2,
      },
      5
    ),
  },
  {
    id: 'stability',
    label: '安定・安心重視',
    weights: buildPresetWeights(
      {
        'base-salary': 8,
        bonus: 8,
        'employment-type': 10,
        'retirement-benefit': 9,
        'social-insurance': 9,
        'rehire-senior': 8,
        'clarity-of-role': 8,
        'ethics-compliance': 9,
        'onboarding-training': 8,
        'team-collaboration': 9,
        'psychological-safety': 9,
        'manager-leadership': 8,
        'diversity-age': 8,
        'financial-stability': 10,
        'no-relocation': 8,
        'low-overtime': 8,
        incentive: 2,
        'new-challenge': 3,
      },
      5
    ),
  },
];

export function getWeightLabel(score: number): string {
  if (score === 0) return '重視しない';
  if (score <= 2) return 'やや低め';
  if (score <= 4) return '低め';
  if (score <= 6) return '標準';
  if (score <= 8) return '高め';
  return '最優先';
}
