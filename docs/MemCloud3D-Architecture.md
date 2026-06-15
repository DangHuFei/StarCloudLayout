# GraphMe 3D/2D 星云架构文档

> 基于 `src/components/MemCloud3D.tsx`（1350 行）的完整实现分析

---

## 1. 概述

GraphMe 的记忆星云是将 AI agent 的多维向量记忆空间可视化的核心界面。每条记忆作为一颗粒子，粒子间的**语义距离 → 远近**、**聚类 → 簇群**、**情绪 → 颜色**，让用户通过空间直觉感知记忆之间的关系。

支持 **3D（竖直螺旋）** 和 **2D（银河系螺旋）** 两种视图模式，通过顶部工具栏一键切换。

技术栈：React Three Fiber (R3F) + Three.js + Drei，核心逻辑在 `MemCloud3D.tsx` 中，连线逻辑提取到独立组件 `SpiralPathLines.tsx`。

---

## 2. 整体架构

`MemCloud3D` 是入口组件，在 `<Canvas>` 内组合 **13 个子组件**。视图模式通过 `viewMode` 状态控制（`'3d'` 或 `'2d'`），切换时 `<Canvas key={`canvas-${viewMode}`}>` 完全销毁重建，确保无残留状态。

```
MemCloud3D (入口)
│
├── DynamicClearColor              动态背景色更新
├── SceneLights                    灯光系统（含情绪主色调点光源）
├── Stars (drei)                   背景星空（仅 3D 暗色模式，300颗）
├── DustParticles                  星尘氛围粒子（仅 3D 模式）
│
├── ParticleCloud                  ⭐ 原始记忆粒子云（核心渲染，useMemo + <primitive>）
├── SpiralPathLines                ⭐ 统一螺旋连线（3D 按 Y 排序 / 2D 按 progress 排序）
├── InsightRings                   洞察记忆光环（三正交环面体）
│
├── RippleEffect                   选中记忆的波纹扩散 + 关联光球
├── ButterflyEffect                纠正洞察的蝴蝶效应（脉冲环 + 依次闪烁）
├── EvolutionEffect                确认/纠正/强化操作光效
│
├── ClusterTags                    粒子标签（HTML overlay，里程碑/高重要性/长按触发）
├── HoldTagController              长按检测（400ms 触发标签展开）
├── HoverDetector                  悬停检测（100ms 节流 Raycaster）
│
├── DemoCameraController           自动演示相机旋转/缩放
├── CameraFlyTo                    选中记忆后相机平滑飞向
├── SearchFlyTo                    搜索后相机飞向匹配粒子群质心
├── ParticlePositionProjector      粒子屏幕坐标投影（供 AutoDemo 使用）
├── InteractionLoop                交互时 invalidate() 触发按需渲染
└── OrbitControlsWithInvalidation  轨道控制器（含演示模式临时禁用）
```

Canvas 外部还有一个 **HTML tooltip**，跟随鼠标显示悬停记忆的标签、情绪色块和 ID。

---

## 3. 核心渲染机制

### 3.1 辉光纹理生成

`createGlowTexture()` 是整个星云视觉风格的基础：

```typescript
// 64×64 canvas 径向渐变纹理
createRadialGradient(32, 32, 0, 32, 32, 32)
  → 0.0  rgba(255,255,255,1)     // 中心全白
  → 0.3  rgba(255,255,255,0.6)   // 半径30%处降至0.6
  → 0.7  rgba(255,255,255,0.15)  // 半径70%处接近透明
  → 1.0  rgba(255,255,255,0)     // 边缘完全透明
```

- 程序化生成 `CanvasTexture`，全局只创建一次
- 作为粒子的 `map` 纹理，使方形像素变为圆形辉光
- 配合 `AdditiveBlending`（暗色模式），粒子叠加产生弥漫星云质感
- 亮色模式使用 `NormalBlending` + 颜色亮度降为 0.7

### 3.2 ParticleCloud — 原始记忆粒子云

使用 Three.js 的 `<points>` + `<bufferGeometry>` 批量渲染所有原始记忆粒子。

**Buffer Attributes**：

| 属性 | 类型 | 说明 |
|------|------|------|
| `position` | Float32Array, itemSize=3 | 粒子 3D 坐标 |
| `color` | Float32Array, itemSize=3 | 粒子 RGB 颜色 |
| `size` | Float32Array, itemSize=1 | 粒子大小 |

**渲染材质**：

```tsx
<pointsMaterial
  size={isLight ? 0.5 : 0.45}    // 基础点大小
  map={glowTexture}               // 辉光纹理
  vertexColors                    // 逐粒子着色
  blending={AdditiveBlending}     // 暗色模式叠加混合
  depthWrite={false}              // 不写深度（透明粒子必须）
  transparent
  opacity={isLight ? 0.95 : 0.9}
  sizeAttenuation                 // 近大远小
/>
```

**过滤逻辑**（useMemo 链）：

1. 按 `navCategory/navSubCategory` 过滤可见记忆
2. 按 `tagFilter` 过滤标签
3. 按 `timeRangeFilter` 过滤时间范围
4. 最终结果存入 `filteredRef` 供点击回调使用

**Key 属性**强制重建 geometry：

```
key={`raw-${visible.length}-${navCategory}-${navSubCategory}-${currentView}-${timeRangeFilter}`}
```

### 3.3 InsightRings — 洞察记忆光环

每条洞察记忆渲染为 **三个正交 torus（环面体）**，形成原子轨道式视觉：

```
      ╱─────╲         ← XY 平面环（opacity 0.7）
     │  ·    │
      ╲─────╱

      ─│─────│─        ← XZ 平面环（旋转 π/2，opacity 0.42）
       │     │

     ─────│─────       ← YZ 平面环（旋转 π/2 绕Z，opacity 0.42）
          │
```

- 固定琥珀金色 `#ffb800`（暗色）/ `#b8860b`（亮色）
- 大小：`ins.size × 0.4`，环半径 `sz × 0.6`，管半径 `0.05`
- 外层包裹一个透明球体（`sphereGeometry` + `opacity=0`）用于点击命中检测

---

## 4. 数据模型（3D 相关字段）

### RawMemory

```typescript
interface RawMemory {
  type: 'raw';
  id: string;
  label: string;                              // 粒子标签文本
  summary: string;                            // 摘要（搜索/tooltip 用）
  color: string;                              // 情绪颜色（如 '#ffb800'）
  size: number;                               // 基础大小
  position3D: [number, number, number];       // 默认 3D 坐标
  positions: Record<string, [number, number, number]>;  // 多视图坐标
  // positions 包含：家庭视图/学习视图/情绪视图/全局视图 四组坐标
  tags?: string[];                            // 用户自定义标签
  dimensions: {
    emotional: { primary: EmotionType; intensity: number; ... };
    value: { importance: number; cqi: number; accessCount: number; privacyLevel: ... };
    narrative: { storyline: string; isMilestone: boolean; ... };
    social: { persons: string[]; ... };
    // ... 共 10 大维度
  };
}
```

### InsightMemory

```typescript
interface InsightMemory {
  type: 'insight';
  id: string;
  category: 'trend' | 'belief' | 'relationship' | 'preference' | 'habit' | 'growth';
  statement: string;              // 洞察陈述
  confidence: number;            // 0-1 置信度
  sourceRawMemoryIds: string[];  // 依据的原始记忆 ID（用于溯源和连线计算）
  position3D: [number, number, number];  // 光环 3D 坐标
  color: string;                 // 固定 '#ffb800'
  size: number;                  // 随 confidence 变化
  userConfirmed: boolean;
  userCorrection?: string;
  userNote?: string;
}
```

### 情绪颜色映射

```typescript
const EMOTION_COLORS = {
  '快乐': '#ffb800',   '悲伤': '#4488ff',   '愤怒': '#ff4444',
  '惊讶': '#ffbb00',   '恐惧': '#9944ff',   '厌恶': '#88aa44',
  '中性': '#888888',   '好奇': '#00f2ff',   '骄傲': '#cc44ff',
  '沮丧': '#4466aa',   '感激': '#44ccaa',   '思念': '#cc88ff',
};
```

---

## 5. 位置计算策略

### 5.1 预计算多视图位置

每条 RawMemory 的 `positions` 字段包含四组预计算坐标：

| 视图 Key | 含义 | 粒子布局逻辑 |
|----------|------|-------------|
| `全局视图` | 全量记忆空间 | 所有维度综合降维 |
| `家庭视图` | 人物+情感+空间 | 家庭相关记忆聚拢 |
| `学习视图` | 知识+活动+时间 | 学习相关记忆聚拢 |
| `情绪视图` | 情感+时间+价值 | 按情绪类型聚类 |

切换视图时：
```typescript
const p = m.positions[currentView] || m.position3D;
```

### 5.2 竖直螺旋分布（3D 模式）

当用户选中导航分类（如"家庭 > 亲子互动"）时，使用确定性哈希在**竖直螺旋**上分布，形成 DNA 单链样式：

```typescript
function getNavPosition(mem, category, subCategory): [number, number, number] {
  const seed = mem.id + category + (subCategory || '');
  const h = Math.abs(hashCode(seed));

  // Y 轴竖直方向 -3 ~ 3 均匀分布
  const y = -3 + 6 * ((h % 10000) / 10000);

  // 螺旋半径 3.5 ±0.4 抖动，避免所有粒子在同一管径上
  const baseRadius = 3.5;
  const radiusJitter = 0.4 * (2 * ((h/100000 % 10000) / 10000) - 1);
  const radius = baseRadius + radiusJitter;

  // 3 圈螺旋，角度随 Y 线性增长 + 微小抖动
  const turns = 3;
  const angleJitter = 0.15 * (2 * ((h/1000000 % 10000) / 10000) - 1);
  const theta = ((y + 3) / 6) * turns * 2 * Math.PI + angleJitter;

  return [r·cos(θ), y, r·sin(θ)];
}
```

**竖直螺旋公式**：`θ = ((y + 3) / 6) × turns × 2π`，Y 从 -3 到 3 线性映射到 0~3 圈。

**原始记忆**：半径 3.5±0.4，Y 范围 [-3, 3]，3 圈螺旋。
**洞察记忆**：半径 4.3±0.3（外侧），Y 范围 [-3, 3]，3 圈螺旋 + 0.3 弧度偏移（与原始记忆错开）。

**设计特点**：
- 竖直螺旋如同 DNA 单链，粒子沿 Y 轴盘旋上升
- 半径抖动 ±0.4 让粒子不在同一管径上，有体积感
- 角度抖动 ±0.15 打破均匀感，更自然
- 洞察记忆在更大半径上 + 角度偏移 0.3，与原始记忆错开不重叠

### 5.3 单臂连续螺旋分布（2D 模式）

2D 模式下所有粒子沿**单臂连续螺旋**从中心到边缘分布，形成银河系图案：

```typescript
function getNavPosition(mem, category, subCategory): [number, number, number] {
  const seed = mem.id + category + (subCategory || '');
  const h = Math.abs(hashCode(seed));

  // progress 0~1，决定粒子在螺旋上的位置
  const progress = ((h % 10000) / 10000);
  const radius = 1.5 + 4.5 * progress;        // 1.5~6.0

  // 3 圈螺旋，角度随 progress 线性增长
  const turns = 3;
  const scatter = 0.08 * (2 * ((h/100000 % 10000) / 10000) - 1);
  const theta = turns * 2 * Math.PI * progress + scatter;

  return [r·cos(θ), 0, r·sin(θ)];
}
```

**单臂螺旋公式**：`θ = turns × 2π × progress`，progress 从 0 到 1 映射到 0~3 圈。

**原始记忆**：半径 1.5~6.0，Y=0（平面），3 圈螺旋。
**洞察记忆**：半径 2.2~6.0，Y=0.3（略高于原始记忆），3 圈螺旋 + 0.2 弧度偏移。

**设计特点**：
- 单臂连续螺旋，所有粒子在一条螺旋线上
- 连线按 `progress`（哈希 % 10000）排序，从中心到边缘平滑连接
- 角度抖动 ±0.08 保持自然感，不影响螺旋形态
- 相机俯视锁定，呈现银河系俯视图效果

---

## 6. 颜色与大小计算

### 6.1 颜色叠加链

粒子颜色按以下顺序依次叠加：

```
基础色（情绪映射）
  → 主题调整（亮色模式 ×0.7 + cap 0.9）
  → 搜索过滤（未匹配 ×0.2 变暗）
  → 相似记忆高亮（匹配 ×1.5，未匹配 ×0.15）
  → 溯源高亮（匹配紫色调，未匹配 ×0.2）
  → 潮汐效果（high: +青蓝光, critical: ×0.85 变暗）
  → 隐私级别（仅自己: 去饱和+0.3偏移, 加密: ×0.15 近乎不可见）
```

### 6.2 大小计算

```
baseSize = 0.2 + importance × 0.6           // 重要性 0-10 → 大小 0.2-0.8
jitter = 0.8 + random() × 0.4               // ±20% 随机抖动打破均匀感
milestone = isMilestone ? 1.5 : 1            // 里程碑记忆放大 1.5 倍
similarBoost = isSimilar ? 1.8 : 1           // 相似记忆放大
tideMultiplier = 0.8 + tideLevel × 0.4      // 潮汐级别 0.8-1.2
traceBoost = isTraced ? 1.5 : 1             // 溯源高亮放大

finalSize = baseSize × jitter × milestone × similarBoost × tideMultiplier × traceBoost
```

---

## 7. 交互系统

### 7.1 悬停检测（HoverDetector）

| 参数 | 值 |
|------|-----|
| 检测方式 | Raycaster 逐粒子 `distanceToPoint` |
| 节流间隔 | 100ms（setTimeout） |
| 命中阈值 | `distance < 1.5` |
| 触发效果 | 显示 HTML tooltip（标签+情绪色块+ID） |

流程：
1. `pointermove` 事件触发，100ms 节流
2. 从鼠标坐标构建 `THREE.Vector2` NDC 坐标
3. Raycaster 从相机发射射线
4. 遍历所有可见粒子位置，找射线到点距离最近的
5. 调用 `onHover({ id, x, y })` 回调

### 7.2 长按检测（HoldTagController）

| 参数 | 值 |
|------|-----|
| 触发方式 | `pointerdown` 后 400ms `setTimeout` |
| 命中阈值 | `distance < 1.8`（比悬停更宽松） |
| 触发效果 | ClusterTags 展开放大标签（含图片） |
| 取消条件 | `pointerup` / `pointerleave` 清除定时器 |

### 7.3 点击交互

**ParticleCloud 点击**：
- 使用 R3F 的 `onClick` 事件，`event.index` 直接映射到 `filteredRef[index]`
- 调用 `selectMemory(mem)` 更新全局选中状态

**InsightRings 点击**：
- 每个洞察的透明命中球体有独立 `onClick`
- 调用 `selectMemory(insight)`

### 7.4 相机飞行动画

**CameraFlyTo**（选中记忆触发）：
```
target = 粒子位置 + offset(2, 1.5, 3)
每帧: camera.position.lerp(target, 0.04)
每帧: camera.lookAt(粒子位置)
结束条件: distance < 0.1
```

**SearchFlyTo**（搜索触发）：
1. 遍历 rawMemories + insightMemories，匹配关键词
2. 计算所有匹配粒子的 **质心**
3. 相机 lerp 飞向质心 + offset(3, 2, 4)

---

## 8. 视觉效果系统

### 8.1 螺旋连线（SpiralPathLines）

**统一连线组件**，替换了原有的 4 个独立线组件（EmotionTrajectoryLines、InsightNetworkLines、EchoLines、AntipodeLines）。

**核心逻辑**：将所有可见粒子排序后用折线依次连接。排序方式取决于视图模式：

| 模式 | 排序方式 | 说明 |
|------|---------|------|
| 3D | `sortByY`（Y 轴排序） | 从底部到顶部依次连接 |
| 2D | `presorted`（按 progress 预排序） | 从中心到边缘沿螺旋连接 |

**视觉**：半透明渐变色折线，opacity 0.12（暗色）/0.15（亮色），颜色沿路径从起点情绪色渐变到终点情绪色。

**设计特点**：
- 每个顶点精确对齐粒子位置，无悬空线
- 3D 模式按 Y 排序，形成竖直螺旋连线
- 2D 模式预排序后跳过内部排序，形成银河系螺旋连线
- 可复用：`SpiralPathLines` 组件接受泛型 `T`，支持任意类型的数据源

**组件 Props**：

| Prop | 类型 | 说明 |
|------|------|------|
| `items` | `T[]` | 要连接的数据项 |
| `getPosition` | `(T) => [number,number,number]` | 获取 3D 坐标 |
| `getColor` | `(T) => string`（可选） | 获取颜色（情绪色） |
| `getLabel` | `(T) => string`（可选） | 获取标签 |
| `color` | `string`（可选） | 统一颜色（覆盖逐点颜色） |
| `opacity` | `number` | 透明度，默认 0.3 |
| `dashed` | `boolean` | 是否虚线 |
| `fadeOut` | `boolean` | 是否淡出 |
| `fadeOutDuration` | `number` | 淡出时长（ms） |
| `presorted` | `boolean` | 是否跳过内部排序（2D 模式使用） |

### 8.2 波纹效果（RippleEffect）

**触发条件**：选中一条 RawMemory 时

**动画元素**：
- 发光球体（`sphereGeometry r=0.15`）：`scale = 1 + sin(t×3) × 0.2` 脉冲
- 扩散环（`ringGeometry`）：`scale = 1 + (t%2) × 0.8`，`opacity = max(0, 0.4 - (t%2)×0.2)`
- 关联光球：共享 storyline 或人物的记忆上，`opacity = 0.2 + sin(t×2+i)×0.15` 闪烁

**关联计算**：`storyline` 相同 OR `persons` 有交集，最多 8 个

### 8.3 星尘粒子（DustParticles）

- 100 颗微小粒子，size 0.02~0.05
- `AdditiveBlending` + `opacity 0.25`（暗色）
- 颜色混合主导情绪色：`brightness × 0.5 + emotionColor × 0.5`
- `useFrame` 动画：每帧 Y 轴 `+= sin(t×0.3+i) × 0.001` 缓慢漂移

### 8.4 蝴蝶效应（ButterflyEffect）

**触发条件**：纠正一条洞察时

**动画流程**：
1. **脉冲阶段**（0~800ms）：被纠正洞察处扩展脉冲环，`scale += 0.08/帧`，`opacity = max(0, 0.5 - scale×0.08)`
2. **涟漪阶段**（800ms~3000ms）：所有受影响洞察依次闪烁，每 300ms 间隔，红/金交替，600ms 周期
3. **结束**（3000ms 后）：自动清除

### 8.5 操作光效（EvolutionEffect）

**触发条件**：确认/纠正/强化洞察时

| 操作类型 | 颜色 | 效果 |
|---------|------|------|
| 确认 | `#44ccaa` 绿色 | 发光球体 + 扩散环 |
| 纠正 | `#ff6b6b` 红色 | 发光球体 + 扩散环 |
| 强化 | `#ffb800` 金色 | 发光球体 + 扩散环 |

持续 1.5 秒。

---

## 9. Canvas 与相机配置

### 9.1 2D/3D 模式对比

| 配置项 | 3D 模式 | 2D 模式 |
|--------|---------|---------|
| 粒子排列 | 竖直螺旋（Y 轴盘旋） | 单臂连续螺旋（平面，Y=0） |
| 相机位置 | `[0, 2, 8]` 侧视角 | `[0, 8, 0]` 俯视 |
| OrbitControls | 自由旋转，`maxPolarAngle=π×0.75` | 锁定俯视，`maxPolarAngle=0` |
| 缩放范围 | 3~15 | 5~20 |
| 背景星空 | 显示（暗色模式） | 隐藏 |
| 星尘粒子 | 显示 | 隐藏 |
| 连线排序 | 按 Y 轴 | 按 progress 预排序 |
| Canvas key | `canvas-3d` | `canvas-2d` |

### 9.2 Canvas 参数

```tsx
<Canvas
  key={`canvas-${viewMode}`}       // 切换时完全重建 Canvas
  camera={{ position: is2D ? [0, 8, 0] : [0, 2, 8], fov: 60, near: 0.1, far: 50 }}
  gl={{ antialias: true, powerPreference: 'high-performance', alpha: false }}
  dpr={[0.75, 1.5]}               // 像素比范围：低性能 0.75 ~ 高清 1.5
  performance={{ min: 0.3 }}       // R3F 内置性能降级下限
/>
```

### 9.3 OrbitControls

```tsx
<OrbitControls
  enableDamping
  dampingFactor={0.08}
  minDistance={is2D ? 5 : 3}
  maxDistance={is2D ? 20 : 15}
  maxPolarAngle={is2D ? 0 : Math.PI × 0.75}  // 2D 锁定俯视
  minPolarAngle={is2D ? 0 : undefined}
  target={[0, 0, 0]}
/>
```

### 9.3 灯光系统（SceneLights）

| 灯光 | 位置 | 强度 | 颜色 |
|------|------|------|------|
| ambientLight | — | 0.6(暗)/0.9(亮) | #ffffff |
| pointLight 1 | [10,10,10] | 0.8(暗)/0.6(亮) | #ffffff |
| pointLight 2 | [-8,-4,-6] | 0.4(暗)/0.3(亮) | **主导情绪色** |

第三盏点光源的颜色根据当前可见记忆的主导情绪动态变化（氛围温度计效果）。

### 9.4 背景色（DynamicClearColor）

通过 `gl.setClearColor(new THREE.Color(color))` 动态更新，避免 Canvas 重建闪烁。

---

## 10. 性能优化要点

### 10.1 按需渲染

- `frameloop="demand"`：Canvas 仅在需要时渲染一帧
- `InteractionLoop`：监听 `pointerdown/pointermove/wheel/demo-camera-move`，触发 `invalidate()`
- 视图切换、时间过滤变化时额外 `invalidate()`

### 10.2 useMemo 缓存

| 缓存对象 | 依赖项 | 说明 |
|---------|--------|------|
| `visible` | rawMemories, navCategory, navSubCategory, tagFilter | 过滤后的可见记忆列表 |
| `positions/colors/sizes` | visible, navCategory, isLight, searchQuery, timeRangeFilter, similarMemoryIds, traceHighlightIds, viewMode | 粒子 buffer 数据 |
| `sortedVisible` | visibleMemories, navCategory, navSubCategory, viewMode | 2D 模式预排序 |

### 10.3 事件节流

| 检测器 | 节流间隔 | 方式 |
|--------|---------|------|
| HoverDetector | 100ms | setTimeout 节流 |
| HoldTagController | 400ms 延迟触发 | setTimeout |

### 10.4 渲染降级

- `dpr={[0.75, 1.5]}`：R3F 在低帧率时自动降低像素比
- `performance={{ min: 0.3 }}`：内置降级下限
- 洞察连线限制 `maxInsights=100`
- 粒子 `depthWrite={false}` 避免透明排序开销

### 10.5 Key 策略

- `<Canvas key={`canvas-${viewMode}`}>` — 2D/3D 切换时完全销毁重建 Canvas，无残留状态
- `ParticleCloud` 和 `DustParticles` 使用 `useMemo` + `<primitive>` 直接创建 Three.js 对象，避免 R3F reconciler 缓存问题

---

## 11. 关键源码索引

| 函数/组件 | 文件:行号 | 说明 |
|-----------|----------|------|
| `createGlowTexture` | MemCloud3D.tsx:11 | 辉光纹理生成 |
| `hashCode` | MemCloud3D.tsx:34 | 确定性哈希函数 |
| `getNavPosition` | MemCloud3D.tsx:45 | 位置计算（3D 竖直螺旋 / 2D 单臂螺旋） |
| `getInsightNavPosition` | MemCloud3D.tsx:84 | 洞察记忆位置计算 |
| `ParticleCloud` | MemCloud3D.tsx:126 | 原始记忆粒子云（useMemo + <primitive>） |
| `InsightRings` | MemCloud3D.tsx:322 | 洞察记忆光环 |
| `RippleEffect` | MemCloud3D.tsx:368 | 选中波纹效果 |
| `SceneLights` | MemCloud3D.tsx:461 | 灯光系统 |
| `InteractionLoop` | MemCloud3D.tsx:490 | 按需渲染控制 |
| `DemoCameraController` | MemCloud3D.tsx:532 | 演示相机旋转 |
| `CameraFlyTo` | MemCloud3D.tsx:588 | 选中飞行动画 |
| `SearchFlyTo` | MemCloud3D.tsx:633 | 搜索飞行动画 |
| `ParticlePositionProjector` | MemCloud3D.tsx:708 | 粒子屏幕坐标投影 |
| `ClusterTags` | MemCloud3D.tsx:748 | 粒子标签 |
| `HoverDetector` | MemCloud3D.tsx:850 | 悬停检测 |
| `DustParticles` | MemCloud3D.tsx:918 | 星尘氛围粒子 |
| `HoldTagController` | MemCloud3D.tsx:999 | 长按检测 |
| `DynamicClearColor` | MemCloud3D.tsx:1074 | 动态背景色 |
| `EvolutionEffect` | MemCloud3D.tsx:1109 | 操作光效 |
| `ButterflyEffect` | MemCloud3D.tsx:1169 | 蝴蝶效应 |
| `MemCloud3D` (入口) | MemCloud3D.tsx:1255 | 主入口组件 |
| `sortedVisible` | MemCloud3D.tsx:1266 | 2D 模式预排序（按 progress） |
| `SpiralPathLines` | SpiralPathLines.tsx:1 | 统一螺旋连线组件 |
| `sortByY` | spiralLinesUtils.ts:11 | Y 轴排序工具 |
| `ViewMode` | types/index.ts:129 | 2D/3D 视图模式类型 |
| `EMOTION_COLORS` | types/index.ts:102 | 情绪颜色映射表 |
| `RawMemory` | types/index.ts:61 | 原始记忆类型定义 |
| `InsightMemory` | types/index.ts:75 | 洞察记忆类型定义 |
| `computeTideLevel` | utils/valueUtils.ts | 记忆潮汐级别计算 |
| `isMemoryInCategory` | utils/navUtils.ts | 记忆分类判断 |
