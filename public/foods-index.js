// 食品の一覧のページ（/foods/）だけが読む、小さなプログラム。
// 2026-12-05 まで、/foods/ はアプリの「食品を調べる」の画面だった（いまは、はじめのページ /）。
// そのころのリンク（/foods/#food=04046・/foods/#compare=04046,04047）で来た人を、いまの場所（/#food=04046）へ送る。
// # のうしろはサーバーに届かないので、ここで見る。ページの中の移動（#group-06 など）では何もしない
;(function () {
  function forward() {
    if (/^#(food|compare)=/.test(location.hash)) location.replace('/' + location.hash)
  }
  forward()
  addEventListener('hashchange', forward)
})()
